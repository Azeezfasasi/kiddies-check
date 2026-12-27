import Class from "@/app/server/models/Class";
import SickBayEntry from "@/app/server/models/SickBayEntry";
import { notifyEach, runAfterResponse } from "@/app/server/lib/push/fanout";
import { getSettings, staffOf } from "@/app/server/lib/staffAttendance";
import type { HealthAccess } from "@/app/server/lib/health";
import { healthLink } from "@/utils/pushAlerts";
import { clock, LEAVES_SCHOOL, leftSchoolText, sickBayAlertText, type EntryKind, type Outcome, type RecentDose } from "@/utils/sickBay";

/**
 * The sick bay and medicine log, server side. Who can do what:
 *   - staff who can see the pupil's health record (class and subject teachers, leaders, learning
 *     specialists, admins) can read the pupil's log and add to it
 *   - parents can read their own child's log, and are told about each entry
 *   - an entry can be corrected by the person who wrote it on the same day (24 hours), or by a
 *     leader, learning specialist or admin at any time; only they can delete one
 */

type OkAccess = Extract<HealthAccess, { ok: true }>;
type Person = { _id: unknown; firstName?: string; lastName?: string } | null | undefined;

export type EntryDoc = {
  _id: unknown;
  school: unknown;
  student: unknown;
  class?: unknown;
  kind: EntryKind;
  at: Date;
  complaint?: string;
  temperature?: number | null;
  action?: string;
  medicines?: { name: string; dose?: string; at: Date }[];
  outcome: Outcome;
  notes?: string;
  tellParent?: boolean;
  parentToldAt?: Date | null;
  recordedBy?: unknown;
  updatedBy?: unknown;
  createdAt?: Date;
};

const CORRECT_WITHIN_MS = 24 * 3_600_000;
const personName = (p: Person) => (p ? `${p.firstName || ""} ${p.lastName || ""}`.trim() : "");
const idOf = (v: unknown) => (v && typeof v === "object" && "_id" in v ? String((v as { _id: unknown })._id) : v ? String(v) : "");

export const isSchoolWide = (access: OkAccess) => access.who === "admin" || access.who === "leader" || access.who === "specialist";

export function canChangeEntry(access: OkAccess, userId: unknown, e: Pick<EntryDoc, "recordedBy" | "createdAt">, now = Date.now()) {
  if (access.who === "parent" || !access.canEdit) return false;
  if (isSchoolWide(access)) return true;
  return idOf(e.recordedBy) === String(userId) && !!e.createdAt && now - new Date(e.createdAt).getTime() < CORRECT_WITHIN_MS;
}

export const canDeleteEntry = (access: OkAccess) => access.canEdit && isSchoolWide(access);

/** An entry as the pages show it. recordedBy should be populated with the person's name. */
export function entryShape(e: EntryDoc & { recordedBy?: Person | unknown; student?: unknown }, extra: Record<string, unknown> = {}) {
  return {
    id: String(e._id),
    kind: e.kind,
    at: e.at,
    complaint: e.complaint || "",
    temperature: typeof e.temperature === "number" ? e.temperature : null,
    action: e.action || "",
    medicines: (e.medicines || []).map((m) => ({ name: m.name, dose: m.dose || "", at: m.at })),
    outcome: e.outcome,
    notes: e.notes || "",
    tellParent: e.tellParent !== false,
    parentToldAt: e.parentToldAt || null,
    recordedBy: personName(e.recordedBy as Person),
    ...extra,
  };
}

/** Medicines given to the pupil at this school in the day around a time, for the repeat-dose check. */
export async function recentDoses(schoolId: string, studentId: unknown, around = new Date(), exceptId?: unknown): Promise<RecentDose[]> {
  const entries = await SickBayEntry.find({
    school: schoolId,
    student: studentId,
    "medicines.at": { $gte: new Date(around.getTime() - 24 * 3_600_000), $lte: new Date(around.getTime() + 24 * 3_600_000) },
    ...(exceptId ? { _id: { $ne: exceptId } } : {}),
  })
    .select("medicines recordedBy")
    .populate("recordedBy", "firstName lastName")
    .lean<{ medicines?: { name: string; at: Date }[]; recordedBy?: Person }[]>();
  return entries.flatMap((e) => (e.medicines || []).map((m) => ({ name: m.name, at: m.at, by: personName(e.recordedBy) })));
}

export const schoolTimeZone = async (schoolId: string) => (await getSettings(schoolId)).timezone;

type AlertInput = {
  entry: Pick<EntryDoc, "_id" | "kind" | "at" | "outcome" | "tellParent">;
  student: { _id: unknown; firstName?: string; class?: unknown; parent?: unknown };
  schoolId: string;
  recorderId: unknown;
  /** A correction that newly sends the pupil home: say so, even if the parent was told before */
  again?: boolean;
};

/**
 * Tells the parent (if the school chose to, and always for medicine or leaving school), and the
 * class teacher when the pupil leaves school. Never the person who wrote the entry.
 */
export async function notifySickBay(o: AlertInput) {
  const recorder = String(o.recorderId);
  const studentId = idOf(o.student._id);
  const parent = idOf(o.student.parent);
  const leaves = LEAVES_SCHOOL.includes(o.entry.outcome);
  const key = `sickbay:${String(o.entry._id)}:${o.again ? o.entry.outcome : "new"}`;

  // The parent and the class teacher are told at the same time (a pupil going home is urgent)
  const toParent = async () => {
    if (!parent || parent === recorder || (o.entry.tellParent === false && !leaves)) return null;
    const time = clock(o.entry.at, await schoolTimeZone(o.schoolId));
    const text = sickBayAlertText({ kind: o.entry.kind, outcome: o.entry.outcome, firstName: o.student.firstName || "", time });
    const r = await notifyEach([parent], () => ({ kind: "sick-bay", key, ...text, url: healthLink(studentId), school: o.schoolId }), "Push sick bay alert");
    await SickBayEntry.updateOne({ _id: o.entry._id }, { $set: { parentToldAt: new Date() } });
    return r;
  };
  const toTeacher = async () => {
    if (!leaves) return null;
    const classId = idOf(o.student.class);
    const [cls, staff] = await Promise.all([classId ? Class.findById(classId).select("classTeacher").lean<{ classTeacher?: unknown } | null>() : null, staffOf(o.schoolId)]);
    const teacher = idOf(cls?.classTeacher);
    if (!teacher || teacher === recorder || !staff.some((s) => s.id === teacher)) return null;
    const text = leftSchoolText({ outcome: o.entry.outcome, firstName: o.student.firstName || "" });
    return notifyEach([teacher], () => ({ kind: "sick-bay", key: `${key}:teacher`, ...text, url: healthLink(studentId), school: o.schoolId }), "Push sick bay alert");
  };
  return Promise.all([toParent(), toTeacher()]);
}

/** Runs after the response has gone, so saving isn't slowed down. */
export function notifySickBayLater(o: AlertInput) {
  runAfterResponse("Push sick bay alerts", () => notifySickBay(o));
}
