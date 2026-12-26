import Attendance from "@/app/server/models/Attendance";
import Class from "@/app/server/models/Class";
import PushPlan from "@/app/server/models/PushPlan";
import School from "@/app/server/models/School";
import StaffAttendance from "@/app/server/models/StaffAttendance";
import Student from "@/app/server/models/Student";
import User from "@/app/server/models/User";
import { isSchoolDay } from "@/app/server/lib/alerts/rules";
import { pushLevel } from "@/app/server/lib/notifications/notify";
import { notifyEach } from "@/app/server/lib/push/fanout";
import { schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { addDays, getSettings, localParts, staffOf, toMinutes, zonedToDate } from "@/app/server/lib/staffAttendance";
import { attendanceReminderText, attendanceSummaryText, signInReminderText, signInSummaryText } from "@/utils/pushAlerts";

/**
 * Morning reminders for staff, on school days only (the school's own days, less holidays):
 *
 *   start + grace (08:00 by default)  teachers who haven't signed in        "Sign-in reminder"
 *   30 minutes later                  school leaders: how many haven't      "Sign-in summary"
 *   09:30                             class teachers, no attendance yet     "Attendance reminder"
 *   10:00                             school leaders: how many classes      "Attendance summary"
 *
 * Only at schools that use the register (a sign-in, or a pupil mark, in the last two weeks) and
 * have it switched on in School Features. Each reminder goes once a day; if the queue runner
 * missed its time by more than two hours it's skipped rather than sent late.
 */

/** Who gets the sign-in reminder (the roles that can choose it). */
const TEACHING_ROLES = ["teacher", "learning-specialist"];
const LATE_LIMIT_MIN = 120;
const ATTENDANCE_REMINDER = "09:30";
const ATTENDANCE_SUMMARY = "10:00";
/** Attendance is saved as midnight of the day; allow for the server's time zone either way */
const dayRange = (ymd: string) => ({ $gte: new Date(Date.parse(`${ymd}T00:00:00Z`) - 12 * 3_600_000), $lt: new Date(Date.parse(`${ymd}T00:00:00Z`) + 12 * 3_600_000) });

type Phase = "signin" | "signin-summary" | "attendance" | "attendance-summary";

/** Schools actively using the staff register / pupil attendance (used in the last 14 days). */
async function activeSchools(now: Date) {
  const since = addDays(localParts("Africa/Lagos", now).day, -14);
  const [staff, pupils] = await Promise.all([
    StaffAttendance.distinct("school", { day: { $gte: since } }),
    Attendance.distinct("school", { date: { $gte: new Date(now.getTime() - 14 * 86_400_000) } }),
  ]);
  return { staff: new Set(staff.map(String)), pupils: new Set(pupils.map(String)) };
}

/** The teachers at the school who haven't signed in (or reported away) today. */
async function notSignedIn(schoolId: string, day: string) {
  const [staff, recorded] = await Promise.all([staffOf(schoolId), StaffAttendance.distinct("user", { school: schoolId, day })]);
  const done = new Set(recorded.map(String));
  return {
    missing: staff.filter((s) => TEACHING_ROLES.includes(s.role) && !done.has(s.id)),
    leaders: staff.filter((s) => s.role === "school-leader").map((s) => s.id),
  };
}

/** Classes with pupils but no attendance marked today, with their class teachers. */
async function unmarkedClasses(schoolId: string, day: string) {
  const classes = await Class.find({ school: schoolId, isActive: { $ne: false } }).select("name section classTeacher").lean<{ _id: unknown; name?: string; section?: string; classTeacher?: unknown }[]>();
  if (!classes.length) return [];
  const [withPupils, markedStudents] = await Promise.all([
    Student.distinct("class", { school: schoolId, isActive: { $ne: false }, class: { $in: classes.map((c) => c._id) } }),
    Attendance.distinct("student", { school: schoolId, date: dayRange(day) }),
  ]);
  const markedClasses = new Set((markedStudents.length ? await Student.distinct("class", { _id: { $in: markedStudents } }) : []).map(String));
  const hasPupils = new Set(withPupils.map(String));
  return classes
    .filter((c) => hasPupils.has(String(c._id)) && !markedClasses.has(String(c._id)))
    .map((c) => ({ id: String(c._id), name: [c.name, c.section].filter(Boolean).join(" ").trim(), teacher: c.classTeacher ? String(c.classTeacher) : null }));
}

async function runPhase(phase: Phase, school: { id: string; name: string }, day: string, expiresAt: Date) {
  const base = { school: school.id, expiresAt };
  if (phase === "signin") {
    const { missing } = await notSignedIn(school.id, day);
    const text = signInReminderText(school.name);
    return notifyEach(missing.map((s) => s.id), () => ({ ...base, kind: "sign-in-reminder", key: `signin-reminder:${school.id}:${day}`, ...text, url: "/dashboard/staff-attendance" }), "Push sign-in reminder");
  }
  if (phase === "signin-summary") {
    const { missing, leaders } = await notSignedIn(school.id, day);
    if (!missing.length) return { told: 0, nobodyMissing: true };
    const text = signInSummaryText(missing.length);
    return notifyEach(leaders, () => ({ ...base, kind: "staff-summary", key: `signin-summary:${school.id}:${day}`, ...text, url: "/dashboard/staff-attendance" }), "Push sign-in summary");
  }
  const unmarked = await unmarkedClasses(school.id, day);
  if (phase === "attendance") {
    const byTeacher = new Map<string, string[]>();
    for (const c of unmarked) if (c.teacher) byTeacher.set(c.teacher, [...(byTeacher.get(c.teacher) || []), c.name]);
    // Only class teachers whose accounts are still active
    const active = await User.find({ _id: { $in: [...byTeacher.keys()] }, isActive: { $ne: false } }).select("_id").lean<{ _id: unknown }[]>();
    return notifyEach(
      active.map((u) => String(u._id)),
      (teacher) => ({ ...base, kind: "attendance-reminder", key: `attendance-reminder:${school.id}:${day}`, ...attendanceReminderText(byTeacher.get(teacher) || []), url: "/dashboard/mark-attendance" }),
      "Push attendance reminder"
    );
  }
  if (!unmarked.length) return { told: 0, allMarked: true };
  const { leaders } = await notSignedIn(school.id, day);
  const text = attendanceSummaryText(unmarked.length);
  return notifyEach(leaders, () => ({ ...base, kind: "staff-summary", key: `attendance-summary:${school.id}:${day}`, ...text, url: "/dashboard/mark-attendance" }), "Push attendance summary");
}

/**
 * Sends whichever of the morning reminders are due now. Safe to call on every queue run: each one
 * is done once per school per day.
 */
export async function planStaffReminders({ now = new Date(), timeBudgetMs = 8_000 }: { now?: Date; timeBudgetMs?: number } = {}) {
  const started = Date.now();
  const { staff, pupils } = await activeSchools(now);
  const ids = [...new Set([...staff, ...pupils])];
  const summary: Record<string, unknown> = {};
  const schoolDayCache = new Map<string, boolean>();

  for (const id of ids) {
    if (Date.now() - started > timeBudgetMs) {
      summary.outOfTime = true;
      break;
    }
    if ((await pushLevel(id)) === "off") continue;
    const settings = await getSettings(id);
    const local = localParts(settings.timezone, now);
    if (!settings.schoolDays.includes(local.weekday)) continue;
    if (!schoolDayCache.has(local.day)) schoolDayCache.set(local.day, await isSchoolDay(local.day));
    if (!schoolDayCache.get(local.day)) continue;

    const signInAt = toMinutes(settings.startTime) + settings.graceMinutes;
    const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    const levels = await schoolFeatureLevels(id);
    const phases: { phase: Phase; at: number; uses: boolean }[] = [
      { phase: "signin", at: signInAt, uses: staff.has(id) && levels["staff-attendance"] === "on" },
      { phase: "signin-summary", at: signInAt + 30, uses: staff.has(id) && levels["staff-attendance"] === "on" },
      { phase: "attendance", at: toMinutes(ATTENDANCE_REMINDER), uses: pupils.has(id) && levels["student-attendance"] === "on" },
      { phase: "attendance-summary", at: toMinutes(ATTENDANCE_SUMMARY), uses: pupils.has(id) && levels["student-attendance"] === "on" },
    ];
    for (const p of phases) {
      if (!p.uses || local.minutes < p.at || local.minutes >= p.at + LATE_LIMIT_MIN) continue;
      const key = `${p.phase}:${id}:${local.day}`;
      if (await PushPlan.exists({ key })) continue;
      const school = await School.findById(id).select("name").lean<{ name?: string } | null>();
      // A reminder is no use after the morning: three hours after its time
      const expiresAt = new Date(zonedToDate(local.day, hhmm(p.at), settings.timezone).getTime() + 3 * 3_600_000);
      try {
        const result = await runPhase(p.phase, { id, name: school?.name || "" }, local.day, expiresAt);
        await PushPlan.create({ key, result }).catch(() => {});
        summary[key] = (result as { told?: number }).told ?? 0;
      } catch (error) {
        // Tried again on the next run; anyone already told is skipped by their key
        summary[key] = { error: (error as Error)?.message };
      }
    }
  }
  return { schools: ids.length, ...summary };
}
