import mongoose from "mongoose";
import PushAlert from "@/app/server/models/PushAlert";
import Exam from "@/app/server/models/Exam";
import ExamAttempt from "@/app/server/models/ExamAttempt";
import ReportCard from "@/app/server/models/ReportCard";
import Student from "@/app/server/models/Student";
import User from "@/app/server/models/User";
import { isSchoolDay, stillMarkedAbsent } from "@/app/server/lib/alerts/rules";
import { notifyUser, pushLevel } from "@/app/server/lib/notifications/notify";
import { absenceExpiresAt, absenceSendAt } from "@/utils/alertTiming";
import { RESULT_TTL_MS, RESULT_WAIT_MS, absenceAlertText, absenceCorrectionText, cbtAlertText, childAttendanceLink, childLink, reportCardAlertText } from "@/utils/pushAlerts";
import type { PushKind } from "@/utils/push";
import { inQuietHours, lagosDate, quietHoursEnd } from "@/utils/whatsappDelivery";

/**
 * Parent alerts that wait and are checked again before they go: absence (15 minutes), report cards
 * and CBT results (10 minutes, so a publish by mistake can be undone).
 *
 * Absence alerts for parents, under the bell and on their phones. Separate from WhatsApp: they work
 * whether or not the school uses WhatsApp or the parent agreed to it. The rules (school days, the
 * 15-minute wait, the 8pm cut-off, "still absent?") are shared with WhatsApp.
 *
 *   absent today      -> queued for 15 minutes' time (7am if that's in quiet hours)
 *   when it's due     -> checked again: still today, still absent, still this parent's child;
 *                        brothers and sisters due together go as one notification
 *   corrected later   -> the notification is replaced with "Attendance update: ... corrected today"
 */

type Id = mongoose.Types.ObjectId | string;
const absenceKey = (studentId: Id, ymd: string) => `absence:${String(studentId)}:${ymd}`;
type AlertDoc = InstanceType<typeof PushAlert>;

/** The child's linked parent, if both are still active. */
export async function linkedParent(studentId: Id) {
  const student = await Student.findById(studentId).select("parent isActive firstName").lean<{ parent?: Id; isActive?: boolean; firstName?: string } | null>();
  if (!student?.parent || student.isActive === false) return null;
  const parent = await User.findById(student.parent).select("isActive accountStatus").lean<{ _id: Id; isActive?: boolean; accountStatus?: string } | null>();
  if (!parent || parent.isActive === false || parent.accountStatus === "deleted" || parent.accountStatus === "suspended") return null;
  return { parentId: parent._id, firstName: student.firstName || "" };
}

/**
 * Called after an attendance mark is saved (never blocks attendance; errors are logged by the caller).
 */
export async function onAttendanceMarkedPush(a: { schoolId: Id; studentId: Id; attendanceId: Id; status: string; ymd: string }) {
  const now = new Date();
  if (a.ymd !== lagosDate(now)) return { state: "not-today" as const };
  const key = absenceKey(a.studentId, a.ymd);

  if (a.status !== "absent") {
    // Present or late now: an alert still waiting calls itself off; one already sent is corrected
    const cancelled = await PushAlert.updateOne({ dedupeKey: key, status: "queued" }, { $set: { status: "cancelled", skipReason: "Corrected before sending" } });
    if (cancelled.modifiedCount) return { state: "cancelled" as const };
    const corrected = await sendAbsenceCorrection({ studentId: a.studentId, ymd: a.ymd });
    return { state: corrected ? ("corrected" as const) : ("nothing" as const) };
  }

  if (!(await isSchoolDay(a.ymd))) return { state: "not-school-day" as const };
  if ((await pushLevel(a.schoolId)) === "off") return { state: "school-off" as const };
  const sendAt = absenceSendAt(now, a.ymd);
  if (!sendAt) return { state: "too-late" as const };
  const p = await linkedParent(a.studentId);
  if (!p) return { state: "no-parent" as const };

  const group = `absence:${a.ymd}`;
  const existing = await PushAlert.findOne({ dedupeKey: key }).select("status").lean<{ _id: unknown; status: string } | null>();
  if (!existing) {
    try {
      await PushAlert.create({ dedupeKey: key, kind: "absence", school: a.schoolId, user: p.parentId, student: a.studentId, related: a.attendanceId, group, ymd: a.ymd, sendAt, expiresAt: absenceExpiresAt(a.ymd) });
    } catch (e) {
      if ((e as { code?: number })?.code !== 11000) throw e;
    }
  } else if (existing.status === "queued" || existing.status === "cancelled" || existing.status === "skipped") {
    // Marked absent again before anything went: (re)start the wait
    await PushAlert.updateOne(
      { _id: existing._id, status: existing.status },
      { $set: { status: "queued", sendAt, user: p.parentId, related: a.attendanceId }, $unset: { skipReason: "", lockedAt: "" } }
    );
  } else {
    // Already told today: once per child per day
    return { state: "already-sent" as const };
  }
  // Brothers and sisters marked absent earlier wait for this one, so they go as one notification
  await PushAlert.updateMany({ status: "queued", user: p.parentId, group }, { $max: { sendAt } });
  return { state: "queued" as const, sendAt };
}

/** Still worth sending: still absent, and still this parent's child. */
async function absenceStillValid(alert: AlertDoc) {
  if (!(await stillMarkedAbsent(alert.related))) return "Corrected before sending";
  return sameParent(alert);
}

/** The child is still linked to the parent the alert is for. */
async function sameParent(alert: AlertDoc) {
  const p = await linkedParent(alert.student);
  if (!p || String(p.parentId) !== String(alert.user)) return "The child is no longer linked to this parent";
  return null;
}

const firstNamesOf = async (ids: string[]) => {
  const kids = await Student.find({ _id: { $in: ids } }).select("firstName").lean<{ _id: unknown; firstName?: string }[]>();
  const byId = new Map(kids.map((k) => [String(k._id), k.firstName || ""]));
  return ids.map((s) => byId.get(s) || "");
};

/**
 * What each kind of alert does when it's due: checked again (a reason not to send, or null), and the
 * notification for the children told together. todayOnly: dropped if not sent the day it was for.
 */
type Handler = {
  todayOnly: boolean;
  stillValid: (alert: AlertDoc) => Promise<string | null>;
  build: (alert: AlertDoc, students: string[]) => Promise<{ title: string; body: string; url: string }>;
};

const HANDLERS: Record<string, Handler> = {
  absence: {
    todayOnly: true,
    stillValid: absenceStillValid,
    build: async (_a, students) => ({ ...absenceAlertText(await firstNamesOf(students)), url: childAttendanceLink(students) }),
  },
  "report-cards": {
    todayOnly: false,
    stillValid: async (alert) => {
      const card = await ReportCard.findById(alert.related).select("status student").lean<{ status?: string; student?: unknown } | null>();
      if (card?.status !== "published" || String(card.student) !== String(alert.student)) return "The report card was unpublished or deleted";
      return sameParent(alert);
    },
    build: async (_a, students) => ({ ...reportCardAlertText(await firstNamesOf(students)), url: childLink(students, "report-cards") }),
  },
  cbt: {
    todayOnly: false,
    stillValid: async (alert) => {
      const attempt = await ExamAttempt.findById(alert.related).select("status exam student").lean<{ status?: string; exam?: unknown; student?: unknown } | null>();
      if (attempt?.status !== "graded" || String(attempt.student) !== String(alert.student)) return "The result is no longer marked";
      const exam = await Exam.findById(attempt.exam).select("status").lean<{ status?: string } | null>();
      if (exam?.status !== "closed") return "The exam was reopened";
      return sameParent(alert);
    },
    build: async (alert, students) => {
      const attempt = await ExamAttempt.findById(alert.related).select("exam").lean<{ exam?: unknown } | null>();
      const exam = attempt ? await Exam.findById(attempt.exam).select("title").lean<{ title?: string } | null>() : null;
      return { ...cbtAlertText(await firstNamesOf(students), exam?.title || ""), url: childLink(students, "results") };
    },
  },
};
export const PUSH_ALERT_KINDS = Object.keys(HANDLERS);

/**
 * Sends the alerts that are due (absence, report cards, CBT results). Run by the queue runner
 * (and the daily cron).
 */
export async function processPushAlerts(o: { limit?: number; timeBudgetMs?: number } = {}) {
  const started = Date.now();
  const now = new Date();
  const today = lagosDate(now);
  await PushAlert.updateMany({ status: "sending", lockedAt: { $lt: new Date(now.getTime() - 5 * 60_000) } }, { $set: { status: "queued" }, $unset: { lockedAt: "" } });
  const due = await PushAlert.find({ status: "queued", sendAt: { $lte: now } }).sort({ sendAt: 1 }).limit(o.limit ?? 100).select("_id").lean<{ _id: unknown }[]>();
  const counts: Record<string, number> = {};
  const count = (k: string) => (counts[k] = (counts[k] || 0) + 1);

  for (const d of due) {
    if (o.timeBudgetMs && Date.now() - started > o.timeBudgetMs) break;
    const alert = await PushAlert.findOneAndUpdate({ _id: d._id, status: "queued" }, { $set: { status: "sending", lockedAt: new Date() } }, { new: true });
    if (!alert) continue;
    const set = async (fields: Record<string, unknown>) => PushAlert.updateOne({ _id: alert._id }, { $set: fields, $unset: { lockedAt: "" } });
    const handler = HANDLERS[alert.kind];
    if (!handler) {
      await set({ status: "skipped", skipReason: "Unknown kind of alert" });
      count("skipped");
      continue;
    }

    // Absence: today only. Every kind: never after it expires, never between 8pm and 7am
    if ((handler.todayOnly && alert.ymd !== today) || now >= alert.expiresAt) {
      await set({ status: "skipped", skipReason: handler.todayOnly ? "No longer for today" : "Too old to send" });
      count("skipped");
      continue;
    }
    if (inQuietHours(now)) {
      const morning = quietHoursEnd(now);
      await set(morning < alert.expiresAt ? { status: "queued", sendAt: morning } : { status: "skipped", skipReason: "Quiet hours until it was too late" });
      count("held");
      continue;
    }
    const invalid = await handler.stillValid(alert);
    if (invalid) {
      await set({ status: "cancelled", skipReason: invalid });
      count("cancelled");
      continue;
    }

    // Brothers and sisters due now (and still valid) go in the same notification
    const students = [String(alert.student)];
    const siblings = await PushAlert.find({ _id: { $ne: alert._id }, status: "queued", kind: alert.kind, user: alert.user, group: alert.group, sendAt: { $lte: new Date(now.getTime() + 60_000) } });
    const folded: unknown[] = [];
    for (const sib of siblings) {
      if (await handler.stillValid(sib)) continue;
      const r = await PushAlert.updateOne({ _id: sib._id, status: "queued" }, { $set: { status: "combined", combinedInto: alert._id } });
      if (r.modifiedCount) {
        folded.push(sib._id);
        if (!students.includes(String(sib.student))) students.push(String(sib.student));
      }
    }

    try {
      const { title, body, url } = await handler.build(alert, students);
      const n = await notifyUser({
        userId: alert.user,
        kind: alert.kind as PushKind,
        key: `${alert.kind}:${String(alert._id)}`,
        title,
        body,
        url,
        school: alert.school,
        tag: alert.group,
        expiresAt: alert.expiresAt,
      });
      if (n.status === "skipped") {
        await set({ status: "skipped", skipReason: n.reason || "Not sent" });
        await PushAlert.updateMany({ _id: { $in: folded } }, { $set: { status: "skipped", skipReason: n.reason || "Not sent" } });
        count("skipped");
        continue;
      }
      await set({ status: "sent", sentAt: new Date(), notification: n.notificationId, students });
      await PushAlert.updateMany({ _id: { $in: folded } }, { $set: { notification: n.notificationId, students } });
      count("sent");
    } catch (error) {
      // Try again on the next run
      await set({ status: "queued", sendAt: new Date(Date.now() + 60_000) });
      await PushAlert.updateMany({ _id: { $in: folded }, status: "combined" }, { $set: { status: "queued" }, $unset: { combinedInto: "" } });
      console.error("[Push alert]", alert.kind, (error as Error)?.message);
      count("error");
    }
  }
  return { due: due.length, ...counts };
}

// ---------------------------------------------------------------------------------------------
// Report cards and CBT results: told 10 minutes after publishing (or closing the exam), so a
// mistake can be undone first, and checked again then. Republishing never tells again.
// ---------------------------------------------------------------------------------------------

async function queueResult(a: { kind: "report-cards" | "cbt"; dedupeKey: string; school: Id; studentId: Id; related: Id; group: string }) {
  if ((await pushLevel(a.school)) === "off") return { state: "school-off" as const };
  const p = await linkedParent(a.studentId);
  if (!p) return { state: "no-parent" as const };
  const now = new Date();
  const sendAt = new Date(now.getTime() + RESULT_WAIT_MS);
  const expiresAt = new Date(now.getTime() + RESULT_TTL_MS);
  const existing = await PushAlert.findOne({ dedupeKey: a.dedupeKey }).select("status combinedInto").lean<{ _id: unknown; status: string; combinedInto?: unknown } | null>();
  if (!existing) {
    try {
      await PushAlert.create({ dedupeKey: a.dedupeKey, kind: a.kind, school: a.school, user: p.parentId, student: a.studentId, related: a.related, group: a.group, ymd: lagosDate(now), sendAt, expiresAt });
    } catch (e) {
      if ((e as { code?: number })?.code !== 11000) throw e;
      return { state: "already-queued" as const };
    }
  } else if (existing.status === "queued" || ((existing.status === "cancelled" || existing.status === "skipped") && !existing.combinedInto)) {
    // Not told yet (e.g. unpublished and published again): wait again from now
    await PushAlert.updateOne(
      { _id: existing._id, status: existing.status },
      { $set: { status: "queued", sendAt, expiresAt, user: p.parentId, related: a.related }, $unset: { skipReason: "", lockedAt: "" } }
    );
  } else {
    return { state: "already-sent" as const };
  }
  // Brothers' and sisters' results waiting for the same parent go together
  await PushAlert.updateMany({ status: "queued", kind: a.kind, user: p.parentId, group: a.group }, { $max: { sendAt } });
  return { state: "queued" as const, sendAt };
}

/** Called when a report card is published (alongside WhatsApp; never blocks publishing). */
export async function onReportCardPublishedPush(card: { _id: Id; school: Id; student: Id; term?: string; academicYear?: string }) {
  return queueResult({
    kind: "report-cards",
    dedupeKey: `report-card:${String(card._id)}`,
    school: card.school,
    studentId: card.student,
    related: card._id,
    group: `report-cards:${String(card.school)}:${card.term || ""}|${card.academicYear || ""}`,
  });
}

type ExamLike = { _id: Id; school: Id; status?: string };

/** Called when staff close an exam: every fully marked attempt gets its alert. */
export async function onExamClosedPush(exam: ExamLike) {
  if ((await pushLevel(exam.school)) === "off") return 0;
  const attempts = await ExamAttempt.find({ exam: exam._id, status: "graded" }).select("student").lean<{ _id: Id; student: Id }[]>();
  for (const at of attempts) await onAttemptGradedPush({ ...exam, status: "closed" }, { ...at, status: "graded" });
  return attempts.length;
}

/** Called after marking: an attempt finished after the exam closed gets its alert then. */
export async function onAttemptGradedPush(exam: ExamLike, attempt: { _id: Id; student: Id; status?: string }) {
  if (exam.status !== "closed" || attempt.status !== "graded") return { state: "not-ready" as const };
  return queueResult({
    kind: "cbt",
    dedupeKey: `cbt:${String(exam._id)}:${String(attempt.student)}`,
    school: exam.school,
    studentId: attempt.student,
    related: attempt._id,
    group: `cbt:${String(exam._id)}`,
  });
}

/**
 * The child was marked present or late after their absence alert went: replace it with a correction.
 * Once per child per day, today only. Between 8pm and 7am it goes under the bell only.
 */
export async function sendAbsenceCorrection(a: { studentId: Id; ymd: string }) {
  const now = new Date();
  if (a.ymd !== lagosDate(now)) return false;
  // Claim the correction first, so it's only ever sent once
  const alert = await PushAlert.findOneAndUpdate(
    { dedupeKey: absenceKey(a.studentId, a.ymd), status: { $in: ["sent", "combined"] }, correctedAt: null },
    { $set: { correctedAt: now } },
    { new: true }
  );
  if (!alert) return false;
  const lead = alert.status === "combined" ? await PushAlert.findById(alert.combinedInto).lean<{ notification?: unknown; students?: unknown[] } | null>() : alert;
  if (!lead?.notification) return false;
  const student = await Student.findById(a.studentId).select("firstName").lean<{ firstName?: string } | null>();
  const { title, body } = absenceCorrectionText(student?.firstName || "");
  // The notification was about this child alone: rewrite it. About brothers and sisters too: a new entry.
  const alone = (lead.students || []).length <= 1;
  const n = await notifyUser({
    userId: alert.user,
    kind: "absence",
    key: `absence-correction:${String(a.studentId)}:${a.ymd}`,
    title,
    body,
    url: childAttendanceLink([a.studentId]),
    school: alert.school,
    tag: alert.group,
    replace: alone ? lead.notification : undefined,
    push: !inQuietHours(now),
    expiresAt: absenceExpiresAt(a.ymd),
  });
  return n.status !== "duplicate" && n.status !== "skipped";
}
