import { type NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { withAudit } from "@/app/server/lib/audit";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import School from "@/app/server/models/School";
import User from "@/app/server/models/User";
import SchoolFeatureSettings from "@/app/server/models/SchoolFeatureSettings";
import SchoolMessage from "@/app/server/models/SchoolMessage";
import { clearFeatureCache, loadSchoolFeatures } from "@/app/server/lib/schoolFeatures";
import { dispatchMessage } from "@/app/server/lib/schoolMessaging";
import { type FeatureLevel, featureLabel, isFeatureLevel, isSchoolFeature, SCHOOL_FEATURE_KEYS, type SchoolFeatureKey } from "@/utils/schoolFeatures";

/**
 * Platform admins switch features on, to view-only, or off per school.
 * GET  → every school with its current levels, plus recent changes
 * PUT  { schoolId, changes: { [feature]: "on" | "read-only" | "off" }, reason?, until?, notify? }
 */

async function admin(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (auth.user.role !== "admin") return { response: NextResponse.json({ success: false, message: "Only platform admins can change school features" }, { status: 403 }) };
  await connectDB();
  return { user: auth.user };
}

type HistoryRow = { key: string; from?: string; to: string; reason?: string; until?: Date | null; by?: unknown; at: Date };

export async function GET(req: NextRequest) {
  try {
    const ctx = await admin(req);
    if ("response" in ctx) return ctx.response;
    const [schools, settings] = await Promise.all([
      School.find({ isActive: { $ne: false } }).select("name location logo").sort({ name: 1 }).lean<{ _id: unknown; name: string; location?: string; logo?: string }[]>(),
      SchoolFeatureSettings.find({}).select("school history").lean<{ school: unknown; history?: HistoryRow[] }[]>(),
    ]);
    const rows = [];
    for (const s of schools) {
      const { levels, details } = await loadSchoolFeatures(String(s._id));
      rows.push({ _id: String(s._id), name: s.name, location: s.location || "", logo: s.logo || "", levels, details });
    }
    const names = new Map(schools.map((s) => [String(s._id), s.name]));
    const history = settings
      .flatMap((d) => (d.history || []).map((h) => ({ ...h, school: String(d.school) })))
      .filter((h) => names.has(h.school))
      .sort((a, b) => +new Date(b.at) - +new Date(a.at))
      .slice(0, 40);
    const people = await User.find({ _id: { $in: [...new Set(history.map((h) => String(h.by)).filter((x) => mongoose.isValidObjectId(x)))] } })
      .select("firstName lastName")
      .lean<{ _id: unknown; firstName?: string; lastName?: string }[]>();
    const who = new Map(people.map((p) => [String(p._id), `${p.firstName || ""} ${p.lastName || ""}`.trim()]));
    return NextResponse.json({
      success: true,
      schools: rows,
      history: history.map((h) => ({
        school: h.school,
        schoolName: names.get(h.school),
        feature: h.key,
        from: h.from || "on",
        to: h.to,
        reason: h.reason || "",
        until: h.until || null,
        by: who.get(String(h.by)) || "Admin",
        at: h.at,
      })),
    });
  } catch (error) {
    console.error("[School features (admin) error]", error);
    return NextResponse.json({ success: false, message: "Couldn't load school features" }, { status: 500 });
  }
}

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const LEVEL_WORDS: Record<FeatureLevel, string> = { on: "turned back on", "read-only": "set to view-only (existing records can be seen, nothing new can be added)", off: "turned off" };

async function putHandler(req: NextRequest) {
  try {
    const ctx = await admin(req);
    if ("response" in ctx) return ctx.response;
    const body = await req.json().catch(() => ({}));
    const bad = (message: string) => NextResponse.json({ success: false, message }, { status: 400 });

    if (!mongoose.isValidObjectId(body.schoolId)) return bad("Choose a school");
    const school = await School.findById(body.schoolId).select("name").lean<{ _id: unknown; name: string } | null>();
    if (!school) return NextResponse.json({ success: false, message: "School not found" }, { status: 404 });
    const changes = body.changes && typeof body.changes === "object" ? Object.entries(body.changes) : [];
    if (!changes.length) return bad("Nothing to change");
    for (const [k, v] of changes) {
      if (!isSchoolFeature(k)) return bad(`Unknown feature: ${k}`);
      if (!isFeatureLevel(v)) return bad(`Choose on, view-only or off for ${featureLabel(k)}`);
    }
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
    let until: Date | null = null;
    if (body.until) {
      until = new Date(body.until);
      if (Number.isNaN(until.getTime())) return bad("The end date isn't valid");
      if (until.getTime() <= Date.now()) return bad("The end date must be in the future");
    }

    const schoolId = String(body.schoolId);
    const current = (await loadSchoolFeatures(schoolId)).levels;
    const real = (changes as [SchoolFeatureKey, FeatureLevel][]).filter(([k, v]) => current[k] !== v);
    if (!real.length) return NextResponse.json({ success: true, changed: 0, message: "Nothing changed" });

    const doc = (await SchoolFeatureSettings.findOne({ school: schoolId })) || new SchoolFeatureSettings({ school: schoolId });
    const now = new Date();
    const keep = (doc.features || []).filter((f: { key: string }) => !real.some(([k]) => k === f.key) && SCHOOL_FEATURE_KEYS.includes(f.key as SchoolFeatureKey));
    doc.set("features", [
      ...keep,
      ...real.filter(([, v]) => v !== "on").map(([key, level]) => ({ key, level, reason, until, changedBy: ctx.user._id, changedAt: now })),
    ]);
    for (const [key, level] of real) doc.history.push({ key, from: current[key], to: level, reason, until: level === "on" ? null : until, by: ctx.user._id, at: now });
    if (doc.history.length > 300) doc.set("history", doc.history.slice(-300));
    await doc.save();
    clearFeatureCache(schoolId);

    // Tell the school's leaders (in their inbox and by email)
    let notified: number | null = null;
    if (body.notify !== false) {
      const lines = real
        .map(([k, v]) => `<li><strong>${esc(featureLabel(k))}</strong>: ${LEVEL_WORDS[v]}</li>`)
        .join("");
      const paused = real.some(([, v]) => v !== "on");
      const untilText = until && paused ? `<p>These changes apply until <strong>${until.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}</strong>.</p>` : "";
      const bodyHtml = `<p>Hello,</p><p>KiddiesCheck has made the following changes for <strong>${esc(school.name)}</strong>:</p><ul>${lines}</ul>${
        reason ? `<p><strong>Reason:</strong> ${esc(reason)}</p>` : ""
      }${untilText}<p>No records have been deleted.${paused ? " Everything will be available again as soon as the feature is turned back on." : ""} If you have any questions, please reply to this message or contact KiddiesCheck.</p>`;
      const message = await SchoolMessage.create({
        school: schoolId,
        sender: ctx.user._id,
        senderRole: "admin",
        subject: paused ? "Some KiddiesCheck features have changed for your school" : "KiddiesCheck features are back on for your school",
        bodyHtml,
        audience: { roles: ["school-leader"], classIds: [] },
        status: "queued",
      });
      const sent = await dispatchMessage(message._id);
      notified = sent?.recipientCount ?? 0;
    }

    return NextResponse.json({ success: true, changed: real.length, notified, levels: (await loadSchoolFeatures(schoolId)).levels });
  } catch (error) {
    console.error("[School features (admin) save error]", error);
    return NextResponse.json({ success: false, message: "Couldn't save the changes" }, { status: 500 });
  }
}

export const PUT = withAudit(putHandler);
