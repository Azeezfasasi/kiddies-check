import { type NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { withAudit } from "@/app/server/lib/audit";
import { markActivityLogged } from "@/app/server/lib/auditContext";
import { bypassesSchoolFeatures, featureGate, schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import School from "@/app/server/models/School";
import { canActOnSchool, canManageMembers } from "@/app/server/lib/schoolMembers";
import ActivityLog from "@/app/server/models/ActivityLog";
import WhatsAppSettings from "@/app/server/models/WhatsAppSettings";
import WhatsAppMessage from "@/app/server/models/WhatsAppMessage";
import { COUNTED, monthlyUsage } from "@/app/server/lib/whatsapp/usage";
import { whatsappConfig } from "@/app/server/lib/whatsapp/config";
import { lagosMonthStart } from "@/utils/whatsappDelivery";
import type { UserDocument } from "@/app/server/models/User";
import { hasAllSchoolAccess } from "@/utils/roles";
import { DEFAULT_SCHOOL_SETTINGS, WHATSAPP_ALERT_KEYS, cleanFeeOffsets, type SchoolAlertSettings } from "@/utils/whatsapp";

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

/** School leaders change the settings; learning specialists and platform staff can look. Teachers can't. */
const canView = (u: UserDocument) => canManageMembers(u.role) || hasAllSchoolAccess(u.role);
const canEdit = (u: UserDocument) => u.role === "admin" || u.role === "school-leader";

type SettingsLean = { enabled?: boolean; alerts?: Record<string, { on?: boolean }>; feeOffsets?: number[]; updatedAt?: Date; updatedBy?: unknown };

function shape(doc: SettingsLean | null): SchoolAlertSettings {
  if (!doc) return structuredClone(DEFAULT_SCHOOL_SETTINGS);
  return {
    enabled: !!doc.enabled,
    alerts: Object.fromEntries(WHATSAPP_ALERT_KEYS.map((k) => [k, { on: !!doc.alerts?.[k]?.on }])) as SchoolAlertSettings["alerts"],
    feeOffsets: doc.feeOffsets?.length ? [...doc.feeOffsets] : [...DEFAULT_SCHOOL_SETTINGS.feeOffsets],
  };
}

async function access(req: NextRequest, schoolId: unknown, mode: "read" | "write") {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (typeof schoolId !== "string" || !mongoose.isValidObjectId(schoolId)) return { response: fail("Choose a school first", 400) };
  if (!canView(auth.user) || !(await canActOnSchool(auth.user, schoolId))) return { response: fail("Only school leaders can see the WhatsApp settings", 403) };
  if (mode === "write" && !canEdit(auth.user)) return { response: fail("Only school leaders can change the WhatsApp settings", 403) };
  const locked = await featureGate(auth.user, schoolId, "whatsapp-alerts", mode);
  if (locked) return { response: locked };
  return { user: auth.user };
}

/** GET /api/whatsapp/settings?schoolId: the school's WhatsApp alert settings. */
export async function GET(req: NextRequest) {
  try {
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const a = await access(req, schoolId, "read");
    if ("response" in a) return a.response;
    const [doc, school, levels, usage, byKind] = await Promise.all([
      WhatsAppSettings.findOne({ school: schoolId }).lean<SettingsLean | null>(),
      School.findById(schoolId).select("name").lean<{ name?: string } | null>(),
      schoolFeatureLevels(schoolId!),
      monthlyUsage(schoolId!),
      WhatsAppMessage.aggregate<{ _id: string; n: number }>([
        { $match: { school: new mongoose.Types.ObjectId(schoolId!), status: { $in: COUNTED }, sentAt: { $gte: lagosMonthStart() } } },
        { $group: { _id: "$kind", n: { $sum: 1 } } },
      ]),
    ]);
    const featureLevel = levels["whatsapp-alerts"];
    return NextResponse.json({
      success: true,
      schoolName: school?.name || "",
      settings: shape(doc),
      featureLevel,
      // View only (School Features) leaves the settings readable but unchangeable, except for platform admins
      canEdit: canEdit(a.user) && (featureLevel === "on" || bypassesSchoolFeatures(a.user)),
      updatedAt: doc?.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
      // This month's messages, estimated cost and limit (the limit is set by platform admins)
      usage: { ...usage, byKind: Object.fromEntries(byKind.map((k) => [k._id, k.n])), costPerMessage: whatsappConfig().costPerMessage },
      // Free plan: no paid alerts, so alerts go by email and parents can message us for free answers
      freeMode: whatsappConfig().costMode === "free",
    });
  } catch (error) {
    console.error("[WhatsApp settings GET error]", error);
    return fail("The WhatsApp settings couldn't be loaded", 500);
  }
}

/** PUT /api/whatsapp/settings { schoolId, enabled, alerts: { absence: { on }, ... }, feeOffsets } */
async function putHandler(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { schoolId?: unknown; enabled?: unknown; alerts?: Record<string, { on?: unknown }>; feeOffsets?: unknown };
    const a = await access(req, body.schoolId, "write");
    if ("response" in a) return a.response;
    const schoolId = body.schoolId as string;

    const before = shape(await WhatsAppSettings.findOne({ school: schoolId }).lean<SettingsLean | null>());
    const next: SchoolAlertSettings = structuredClone(before);
    if (typeof body.enabled === "boolean") next.enabled = body.enabled;
    for (const k of WHATSAPP_ALERT_KEYS) if (typeof body.alerts?.[k]?.on === "boolean") next.alerts[k].on = body.alerts[k].on as boolean;
    if (body.feeOffsets !== undefined) {
      const offsets = cleanFeeOffsets(body.feeOffsets);
      if (!offsets) return fail("Choose between 1 and 5 reminder days, up to 30 days before or after the due date", 400);
      next.feeOffsets = offsets;
    }

    if (JSON.stringify(before) === JSON.stringify(next)) return NextResponse.json({ success: true, settings: next, canEdit: true, unchanged: true });

    await WhatsAppSettings.updateOne({ school: schoolId }, { $set: { ...next, updatedBy: a.user._id }, $unset: { feesPlannedOn: "" }, $setOnInsert: { school: schoolId } }, { upsert: true });

    const changes: string[] = [];
    if (before.enabled !== next.enabled) changes.push(`WhatsApp alerts ${next.enabled ? "on" : "off"}`);
    for (const k of WHATSAPP_ALERT_KEYS) if (before.alerts[k].on !== next.alerts[k].on) changes.push(`${k} ${next.alerts[k].on ? "on" : "off"}`);
    if (before.feeOffsets.join() !== next.feeOffsets.join()) changes.push(`fee reminder days ${next.feeOffsets.join(", ")}`);
    await ActivityLog.create({
      user: a.user._id,
      email: a.user.email,
      firstName: a.user.firstName,
      lastName: a.user.lastName,
      userRole: a.user.role,
      school: schoolId,
      action: "update",
      entityType: "whatsapp-settings",
      entityId: schoolId,
      entityName: "WhatsApp alerts",
      description: `Changed WhatsApp alert settings: ${changes.join("; ")}`,
      changes: { before, after: next },
    });
    markActivityLogged();
    return NextResponse.json({ success: true, settings: next, canEdit: true });
  } catch (error) {
    console.error("[WhatsApp settings PUT error]", error);
    return fail("The WhatsApp settings couldn't be saved", 500);
  }
}

export const PUT = withAudit(putHandler);
