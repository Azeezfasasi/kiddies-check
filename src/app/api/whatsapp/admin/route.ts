import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { withAudit } from "@/app/server/lib/audit";
import { markActivityLogged } from "@/app/server/lib/auditContext";
import ActivityLog from "@/app/server/models/ActivityLog";
import WhatsAppMessage from "@/app/server/models/WhatsAppMessage";
import WhatsAppState from "@/app/server/models/WhatsAppState";
import WhatsAppTemplate from "@/app/server/models/WhatsAppTemplate";
import { whatsappConfig } from "@/app/server/lib/whatsapp/config";
import { enqueue, getProvider, getState, processQueue } from "@/app/server/lib/whatsapp/queue";
import { maskPhone, normalizePhone } from "@/utils/phone";
import mongoose from "mongoose";
import School from "@/app/server/models/School";
import WhatsAppSettings from "@/app/server/models/WhatsAppSettings";
import { COUNTED } from "@/app/server/lib/whatsapp/usage";
import { freeRepliesSummary } from "@/app/server/lib/whatsapp/replies";
import { TEMPLATES } from "@/utils/whatsappTemplates";
import { lagosMonthStart, monthKey, onTestList, usageLevel } from "@/utils/whatsappDelivery";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

async function adminOnly(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (auth.user.role !== "admin") return { response: fail("Only platform admins can manage WhatsApp", 403) };
  return { user: auth.user };
}

const MAX_LIMIT = 100_000;

/** This month's messages and estimated cost per school, with each school's limit. */
async function costBySchool(defaultLimit: number) {
  const now = new Date();
  const [rows, settings] = await Promise.all([
    WhatsAppMessage.aggregate<{ _id: mongoose.Types.ObjectId; n: number; cost: number }>([
      { $match: { school: { $ne: null }, status: { $in: COUNTED }, sentAt: { $gte: lagosMonthStart(now) } } },
      { $group: { _id: "$school", n: { $sum: 1 }, cost: { $sum: { $ifNull: ["$estimatedCost", 0] } } } },
    ]),
    WhatsAppSettings.find({ $or: [{ enabled: true }, { monthlyLimit: { $exists: true } }] }).select("school enabled monthlyLimit").lean<{ school: mongoose.Types.ObjectId; enabled?: boolean; monthlyLimit?: number }[]>(),
  ]);
  const ids = [...new Set([...rows.map((r) => String(r._id)), ...settings.map((s) => String(s.school))])];
  const schools = await School.find({ _id: { $in: ids } }).select("name").lean<{ _id: unknown; name?: string }[]>();
  const nameOf = new Map(schools.map((s) => [String(s._id), s.name || "Unnamed school"]));
  const settingsOf = new Map(settings.map((s) => [String(s.school), s]));
  const usedOf = new Map(rows.map((r) => [String(r._id), r]));
  const list = ids.map((id) => {
    const s = settingsOf.get(id);
    const u = usedOf.get(id);
    const limit = typeof s?.monthlyLimit === "number" ? s.monthlyLimit : defaultLimit;
    return { schoolId: id, name: nameOf.get(id) || "Unknown school", enabled: !!s?.enabled, customLimit: typeof s?.monthlyLimit === "number", ...usageLevel(u?.n || 0, limit), estimatedCost: Math.round((u?.cost || 0) * 100) / 100 };
  });
  list.sort((a, b) => b.used - a.used || a.name.localeCompare(b.name));
  return { month: monthKey(now), schools: list, totals: { used: list.reduce((n, s) => n + s.used, 0), estimatedCost: Math.round(list.reduce((n, s) => n + s.estimatedCost, 0) * 100) / 100 } };
}

/** Recent messages that failed or may not have gone, newest first. */
async function recentFailures() {
  const list = await WhatsAppMessage.find({ status: { $in: ["failed", "unknown"] }, updatedAt: { $gte: new Date(Date.now() - 14 * 86_400_000) } })
    .sort({ updatedAt: -1 })
    .limit(25)
    .select("school kind phone status lastError fallbackAt updatedAt")
    .populate("school", "name")
    .lean<{ _id: unknown; school?: { name?: string } | null; kind: string; phone: string; status: string; lastError?: { code?: number; message?: string }; fallbackAt?: Date; updatedAt: Date }[]>();
  return list.map((m) => ({
    id: String(m._id),
    school: m.school?.name || (m.kind === "test" ? "Test message" : "—"),
    kind: m.kind,
    phone: maskPhone(m.phone),
    status: m.status,
    error: m.lastError?.message || "",
    code: m.lastError?.code ?? null,
    emailed: !!m.fallbackAt,
    at: m.updatedAt,
  }));
}

/** GET /api/whatsapp/admin: connection set-up (never the secrets themselves), queue and templates. */
export async function GET(req: NextRequest) {
  try {
    const a = await adminOnly(req);
    if ("response" in a) return a.response;
    const cfg = whatsappConfig();
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [state, counts, templates, cost, failures, replies] = await Promise.all([
      getState(),
      WhatsAppMessage.aggregate<{ _id: string; n: number }>([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
      WhatsAppTemplate.find().sort({ name: 1 }).select("name language status category paused pausedReason lastEventAt").lean(),
      costBySchool(cfg.defaultMonthlyLimit),
      recentFailures(),
      freeRepliesSummary(),
    ]);
    // The templates the alerts use, and what Meta last said about each
    const known = new Map((templates as { name: string; status?: string; paused?: boolean; pausedReason?: string }[]).map((t) => [t.name, t]));
    const required = Object.values(TEMPLATES).map((t) => {
      const k = known.get(t.name);
      return { name: t.name, language: t.language, status: k?.status || null, paused: !!k?.paused, pausedReason: k?.pausedReason || null };
    });
    return NextResponse.json({
      success: true,
      config: {
        graphVersion: cfg.graphVersion,
        phoneNumberId: cfg.phoneNumberId,
        businessAccountId: cfg.businessAccountId,
        hasAccessToken: cfg.hasAccessToken,
        hasAppSecret: cfg.hasAppSecret,
        hasVerifyToken: cfg.hasVerifyToken,
        hasCronSecret: !!process.env.CRON_SECRET,
        provider: cfg.provider,
        mode: cfg.mode,
        liveRequestedOutsideProduction: cfg.liveRequestedOutsideProduction,
        testNumbers: cfg.testNumbers.map(maskPhone),
        testTemplate: cfg.testTemplate,
        dailyRecipientLimit: cfg.dailyRecipientLimit,
        costPerMessage: cfg.costPerMessage,
        defaultMonthlyLimit: cfg.defaultMonthlyLimit,
        costMode: cfg.costMode,
        publicNumber: cfg.publicNumber ? `+${cfg.publicNumber}` : "",
      },
      state: {
        emergencyStop: !!state.emergencyStop,
        emergencyStopAt: state.emergencyStopAt || null,
        authError: state.authError?.message ? { message: state.authError.message, at: state.authError.at } : null,
        lastRunAt: state.lastRunAt || null,
        lastRun: state.lastRun || null,
      },
      counts: Object.fromEntries(counts.map((c) => [c._id, c.n])),
      templates,
      required,
      cost,
      failures,
      replies,
    });
  } catch (error) {
    console.error("[WhatsApp admin GET]", (error as Error)?.message);
    return fail("The WhatsApp status couldn't be loaded", 500);
  }
}

/**
 * POST /api/whatsapp/admin
 *   { action: "check" }               asks Meta whether the token and number work
 *   { action: "test", phone }         sends the test template, only to an approved test number
 *   { action: "emergency-stop", on }  stops (or restarts) all WhatsApp sending; queued alerts wait
 *   { action: "set-limit", schoolId, limit }  a school's messages per month (null: platform default)
 * The last two are recorded in Logs.
 */
async function postHandler(req: NextRequest) {
  try {
    const a = await adminOnly(req);
    if ("response" in a) return a.response;
    const user = a.user;
    const body = (await req.json().catch(() => ({}))) as { action?: string; phone?: string; on?: unknown; schoolId?: unknown; limit?: unknown };
    const log = async (entityType: string, entityId: string, entityName: string, description: string, school?: string) => {
      await ActivityLog.create({ user: user._id, email: user.email, firstName: user.firstName, lastName: user.lastName, userRole: user.role, ...(school ? { school } : {}), action: "update", entityType, entityId, entityName, description });
      markActivityLogged();
    };

    if (body.action === "emergency-stop") {
      if (typeof body.on !== "boolean") return fail("Say whether to stop or restart sending", 400);
      await WhatsAppState.updateOne(
        { key: "global" },
        body.on ? { $set: { emergencyStop: true, emergencyStopBy: user._id, emergencyStopAt: new Date() } } : { $set: { emergencyStop: false }, $unset: { emergencyStopBy: "", emergencyStopAt: "" } },
        { upsert: true }
      );
      await log("whatsapp-emergency-stop", "global", "WhatsApp", body.on ? "Turned on the WhatsApp emergency stop: nothing is sent" : "Turned off the WhatsApp emergency stop: sending resumed");
      return NextResponse.json({ success: true, emergencyStop: body.on });
    }

    if (body.action === "set-limit") {
      const schoolId = typeof body.schoolId === "string" && mongoose.isValidObjectId(body.schoolId) ? body.schoolId : null;
      if (!schoolId) return fail("Choose a school", 400);
      const school = await School.findById(schoolId).select("name").lean<{ name?: string } | null>();
      if (!school) return fail("School not found", 404);
      const reset = body.limit === null || body.limit === "";
      const limit = Number(body.limit);
      if (!reset && (!Number.isInteger(limit) || limit < 0 || limit > MAX_LIMIT)) return fail(`Enter a whole number from 0 to ${MAX_LIMIT.toLocaleString("en-GB")}`, 400);
      // A new limit means new 80% and "reached" notices for this month
      await WhatsAppSettings.updateOne(
        { school: schoolId },
        { ...(reset ? { $unset: { monthlyLimit: "", limitWarnedFor: "", limitReachedFor: "" } } : { $set: { monthlyLimit: limit }, $unset: { limitWarnedFor: "", limitReachedFor: "" } }), $setOnInsert: { school: schoolId } },
        { upsert: true }
      );
      const label = reset ? `the platform default (${whatsappConfig().defaultMonthlyLimit})` : String(limit);
      await log("whatsapp-limit", schoolId, school.name || "School", `Set the WhatsApp monthly limit for ${school.name || "a school"} to ${label}`, schoolId);
      return NextResponse.json({ success: true, limit: reset ? null : limit });
    }
    const cfg = whatsappConfig();

    if (body.action === "check") {
      const r = await getProvider(cfg).checkConnection();
      if (r.ok) await WhatsAppState.updateOne({ key: "global" }, { $unset: { authError: "" } });
      else if ("kind" in r && (r.kind === "auth" || r.kind === "config")) await WhatsAppState.updateOne({ key: "global" }, { $set: { authError: { message: r.message, at: new Date() } } }, { upsert: true });
      return NextResponse.json({ success: true, connection: r });
    }

    if (body.action === "test") {
      const p = normalizePhone(body.phone || "");
      if (p.status !== "valid" || !p.e164) return fail(p.issue ? `Check the number: ${p.issue}.` : "Enter a phone number.", 400);
      if (!onTestList(p.e164, cfg.testNumbers)) {
        return fail("That number isn't on the approved test list (WHATSAPP_TEST_NUMBERS). Test messages only go to approved numbers.", 400);
      }
      const recent = await WhatsAppMessage.countDocuments({ kind: "test", createdBy: user._id, createdAt: { $gte: new Date(Date.now() - 20_000) } });
      if (recent) return fail("Please wait a few seconds between test messages.", 429);

      const { message } = await enqueue({ kind: "test", dedupeKey: `test:${String(user._id)}:${Date.now()}`, phone: p.e164, template: cfg.testTemplate, createdBy: user._id });
      const run = await processQueue({ onlyId: String(message._id), limit: 1 });
      const after = await WhatsAppMessage.findById(message._id).select("status skipReason lastError waMessageId").lean<{ status: string; skipReason?: string; lastError?: { message?: string } } | null>();

      await ActivityLog.create({
        user: user._id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        userRole: user.role,
        action: "send",
        entityType: "whatsapp-test",
        entityId: String(message._id),
        entityName: maskPhone(p.e164),
        description: `WhatsApp test message to ${maskPhone(p.e164)}: ${after?.status || "queued"}`,
      });
      markActivityLogged();

      const status = after?.status || "queued";
      const reason = after?.lastError?.message || after?.skipReason || run.stoppedBy || "";
      return NextResponse.json({ success: true, status, reason, sent: ["sent", "delivered", "read"].includes(status) });
    }

    return fail("Unknown action", 400);
  } catch (error) {
    console.error("[WhatsApp admin POST]", (error as Error)?.message);
    return fail("That didn't work. Please try again.", 500);
  }
}

export const POST = withAudit(postHandler);
