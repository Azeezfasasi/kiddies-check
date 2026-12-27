import Class from "@/app/server/models/Class";
import Subject from "@/app/server/models/Subject";
import { schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { notifyEach, runAfterResponse } from "@/app/server/lib/push/fanout";
import { staffOf } from "@/app/server/lib/staffAttendance";
import { healthLink, healthUpdateText } from "@/utils/pushAlerts";

/**
 * "Ada's health record has changed." under the bell (and on the phone, if wanted) when a pupil's
 * health record is changed, never saying what changed. Who is told:
 *   - the pupil's class teacher and the teachers of subjects in the class (current staff only)
 *   - changed by school staff: the pupil's parent too
 *   - changed by the parent: the school leaders too, so the school knows
 * Never the person who made the change. "Still correct" with no changes tells nobody.
 * Unread alerts about the same pupil combine into one entry.
 */
export type HealthChange = {
  schoolId: string;
  student: { _id: unknown; firstName?: string; class?: unknown; parent?: unknown };
  editorId: unknown;
  byParent: boolean;
};

const idOf = (v: unknown) => (v && typeof v === "object" && "_id" in v ? String((v as { _id: unknown })._id) : v ? String(v) : "");

/** The people to tell about this change, without the person who made it. */
export async function healthAudience(c: HealthChange) {
  const classId = idOf(c.student.class);
  const [cls, subjects, staff] = await Promise.all([
    classId ? Class.findById(classId).select("classTeacher").lean<{ classTeacher?: unknown } | null>() : null,
    classId ? Subject.find({ school: c.schoolId, classes: classId, teacher: { $ne: null } }).select("teacher").lean<{ teacher?: unknown }[]>() : [],
    staffOf(c.schoolId),
  ]);
  const current = new Set(staff.map((s) => s.id));
  const teachers = [cls?.classTeacher, ...subjects.map((s) => s.teacher)].map(idOf).filter((id) => id && current.has(id));
  const others = c.byParent ? staff.filter((s) => s.role === "school-leader").map((s) => s.id) : [idOf(c.student.parent)];
  const editor = idOf(c.editorId);
  return [...new Set([...teachers, ...others])].filter((id) => id && id !== editor);
}

export async function notifyHealthChange(c: HealthChange) {
  if ((await schoolFeatureLevels(c.schoolId))["health-records"] === "off") return { told: 0 };
  const users = await healthAudience(c);
  const studentId = idOf(c.student._id);
  const key = `health:${studentId}:${Date.now()}`;
  return notifyEach(
    users,
    () => ({
      kind: "health-updates",
      key,
      group: `health:${studentId}`,
      title: (n) => healthUpdateText(n, c.student.firstName || "", c.byParent).title,
      body: (n) => healthUpdateText(n, c.student.firstName || "", c.byParent).body,
      url: healthLink(studentId),
      school: c.schoolId,
    }),
    "Push health alert"
  );
}

/** Runs after the response has gone, so saving isn't slowed down. */
export function notifyHealthChangeLater(c: HealthChange) {
  runAfterResponse("Push health alerts", () => notifyHealthChange(c));
}
