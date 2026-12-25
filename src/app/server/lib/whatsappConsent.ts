import mongoose, { Types } from "mongoose";
import ActivityLog from "@/app/server/models/ActivityLog";
import School from "@/app/server/models/School";
import SchoolMember from "@/app/server/models/SchoolMember";
import Student from "@/app/server/models/Student";
import type { UserDocument } from "@/app/server/models/User";
import { canActOnSchool, canManageMembers } from "@/app/server/lib/schoolMembers";
import { maskPhone } from "@/utils/phone";
import {
  CONSENT_VERSION,
  WHATSAPP_ALERT_KEYS,
  consentState,
  consentWording,
  parentOptedOut,
  wantsAlert,
  type ConsentSource,
  type StaffConsentMethod,
  type WhatsAppAlertKey,
} from "@/utils/whatsapp";

/**
 * Parents' WhatsApp consent. Consent is never assumed from a number being on file: it is
 * given by the parent (registration, profile) or recorded by school staff the parent told
 * directly, and every change is written to Logs. A parent who turned WhatsApp off can only
 * turn it back on themselves.
 */

type Actor = { _id: unknown; email?: string; firstName?: string; lastName?: string; role?: string; schoolId?: unknown; managedSchools?: unknown[] };
type WhatsAppDoc = NonNullable<UserDocument["whatsapp"]>;

/** Names of the schools the parent's children attend (for the consent wording). */
export async function parentSchoolNames(parent: { _id: unknown; schoolId?: unknown; requestedSchoolId?: unknown }) {
  const ids = (await Student.find({ parent: parent._id, isActive: true }).distinct("school")).map(String);
  if (!ids.length) for (const s of [parent.schoolId, parent.requestedSchoolId]) if (s) ids.push(String(s));
  if (!ids.length) return [];
  const schools = await School.find({ _id: { $in: ids.filter((x) => mongoose.isValidObjectId(x)) } }).select("name").sort({ name: 1 }).lean<{ name?: string }[]>();
  return schools.map((s) => s.name || "").filter(Boolean);
}

/** What a parent's WhatsApp set-up looks like on screen. The number is masked for staff. */
export function whatsappView(wa: WhatsAppDoc | null | undefined, { forStaff }: { forStaff: boolean }) {
  const state = consentState(wa);
  return {
    phone: forStaff ? maskPhone(wa?.phone) : wa?.phone || "",
    phoneStatus: wa?.phoneStatus || "missing",
    phoneIssue: wa?.phoneIssue || "",
    consent: {
      status: state.status,
      active: state.active,
      reason: state.reason,
      at: wa?.consent?.at ? new Date(wa.consent.at).toISOString() : null,
      source: wa?.consent?.source || null,
      method: wa?.consent?.method || null,
      optedOutByParent: parentOptedOut(wa),
    },
    alerts: Object.fromEntries(WHATSAPP_ALERT_KEYS.map((k) => [k, wantsAlert(wa, k)])) as Record<WhatsAppAlertKey, boolean>,
  };
}

type ConsentChange = {
  status: "granted" | "withdrawn";
  source: ConsentSource;
  wording: string;
  method?: StaffConsentMethod;
  note?: string;
  schoolId?: string | null;
};

/**
 * Sets a parent's consent and writes it to Logs. `user` is the parent's (hydrated) account; the
 * caller saves nothing else on it. Returns false when nothing changed.
 */
export async function setConsent(user: UserDocument, change: ConsentChange, actor: Actor) {
  const wa = user.whatsapp as WhatsAppDoc | undefined;
  const before = { status: wa?.consent?.status || "none", source: wa?.consent?.source || null };
  // Already off: nothing to do, unless the parent now turns it off themselves (profile or STOP) after
  // staff had recorded it. That must be saved, because only the parent can undo their own opt-out.
  const parentSaysStop = change.source === "profile" || change.source === "stop-reply";
  if (before.status === "withdrawn" && change.status === "withdrawn" && (parentOptedOut(wa) || !parentSaysStop)) return false;

  const consent = {
    status: change.status,
    phone: change.status === "granted" ? wa?.phone || undefined : wa?.consent?.phone || undefined,
    at: new Date(),
    source: change.source,
    wording: change.wording,
    wordingVersion: CONSENT_VERSION,
    recordedBy: actor._id as Types.ObjectId,
    method: change.method,
    note: change.note ? change.note.slice(0, 300) : undefined,
    school: change.schoolId ? new Types.ObjectId(change.schoolId) : undefined,
  };
  user.set("whatsapp.consent", consent);
  await user.save({ validateBeforeSave: false });

  const name = `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.email;
  const how = change.source === "staff" ? ` (recorded by staff: ${change.method || "other"})` : change.source === "registration" ? " at registration" : change.source === "stop-reply" ? " by replying STOP" : change.source === "start-reply" ? " by replying START" : "";
  await ActivityLog.create({
    user: actor._id,
    email: actor.email,
    firstName: actor.firstName,
    lastName: actor.lastName,
    userRole: actor.role,
    school: change.schoolId || undefined,
    action: "update",
    entityType: "whatsapp-consent",
    entityId: String(user._id),
    entityName: name,
    description: `WhatsApp alerts ${change.status === "granted" ? "turned on" : "turned off"} for ${name}${how}`,
    changes: {
      before,
      after: { status: change.status, source: change.source, method: change.method || null, number: maskPhone(consent.phone), wordingVersion: CONSENT_VERSION },
    },
  });
  return true;
}

/** Turns alert types on or off for a parent; written to Logs. */
export async function setAlertChoices(user: UserDocument, choices: Partial<Record<WhatsAppAlertKey, boolean>>, actor: Actor) {
  const changed: string[] = [];
  for (const k of WHATSAPP_ALERT_KEYS) {
    if (typeof choices[k] !== "boolean") continue;
    if (wantsAlert(user.whatsapp as WhatsAppDoc, k) !== choices[k]) changed.push(`${k} ${choices[k] ? "on" : "off"}`);
    user.set(`whatsapp.alerts.${k}`, choices[k]);
  }
  if (!changed.length) return false;
  await user.save({ validateBeforeSave: false });
  await ActivityLog.create({
    user: actor._id,
    email: actor.email,
    firstName: actor.firstName,
    lastName: actor.lastName,
    userRole: actor.role,
    action: "update",
    entityType: "whatsapp-consent",
    entityId: String(user._id),
    entityName: `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.email,
    description: `WhatsApp alert choices changed: ${changed.join(", ")}`,
    changes: { before: null, after: { alerts: choices } },
  });
  return true;
}

/** Staff who can record a parent's consent at this school: school leaders and learning specialists (and admins). */
export async function canRecordConsent(actor: Actor & { role: string }, schoolId: string) {
  if (!canManageMembers(actor.role)) return false;
  return canActOnSchool(actor as never, schoolId);
}

/** Is this parent connected to the school (a child there, or a parent membership)? */
export async function parentAtSchool(parentId: string, schoolId: string) {
  if (!mongoose.isValidObjectId(parentId) || !mongoose.isValidObjectId(schoolId)) return false;
  const [child, member] = await Promise.all([
    Student.exists({ parent: parentId, school: schoolId, isActive: true }),
    SchoolMember.exists({ user: parentId, school: schoolId, role: "parent", status: { $in: ["active", "invited"] } }),
  ]);
  return !!(child || member);
}

export { consentWording };
