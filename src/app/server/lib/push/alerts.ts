import mongoose from "mongoose";
import PushAlert from "@/app/server/models/PushAlert";
import Student from "@/app/server/models/Student";
import User from "@/app/server/models/User";
import { isSchoolDay, stillMarkedAbsent } from "@/app/server/lib/alerts/rules";
import { notifyUser, pushLevel } from "@/app/server/lib/notifications/notify";
import { absenceExpiresAt, absenceSendAt } from "@/utils/alertTiming";
import { absenceAlertText, absenceCorrectionText, childAttendanceLink } from "@/utils/pushAlerts";
import { inQuietHours, lagosDate, quietHoursEnd } from "@/utils/whatsappDelivery";

/**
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
async function linkedParent(studentId: Id) {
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
async function stillValid(alert: AlertDoc) {
  if (!(await stillMarkedAbsent(alert.related))) return "Corrected before sending";
  const p = await linkedParent(alert.student);
  if (!p || String(p.parentId) !== String(alert.user)) return "The child is no longer linked to this parent";
  return null;
}

/**
 * Sends the absence alerts that are due. Run by the 5-minute queue runner (and the daily cron).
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

    // Today only, never between 8pm and 7am
    if (alert.ymd !== today || now >= alert.expiresAt) {
      await set({ status: "skipped", skipReason: "No longer for today" });
      count("skipped");
      continue;
    }
    if (inQuietHours(now)) {
      const morning = quietHoursEnd(now);
      await set(morning < alert.expiresAt ? { status: "queued", sendAt: morning } : { status: "skipped", skipReason: "Quiet hours until it was too late" });
      count("held");
      continue;
    }
    const invalid = await stillValid(alert);
    if (invalid) {
      await set({ status: "cancelled", skipReason: invalid });
      count("cancelled");
      continue;
    }

    // Brothers and sisters due now (and still absent) go in the same notification
    const students = [String(alert.student)];
    const siblings = await PushAlert.find({ _id: { $ne: alert._id }, status: "queued", user: alert.user, group: alert.group, sendAt: { $lte: new Date(now.getTime() + 60_000) } });
    const folded: unknown[] = [];
    for (const sib of siblings) {
      if (await stillValid(sib)) continue;
      const r = await PushAlert.updateOne({ _id: sib._id, status: "queued" }, { $set: { status: "combined", combinedInto: alert._id } });
      if (r.modifiedCount) {
        folded.push(sib._id);
        if (!students.includes(String(sib.student))) students.push(String(sib.student));
      }
    }

    try {
      const kids = await Student.find({ _id: { $in: students } }).select("firstName").lean<{ _id: unknown; firstName?: string }[]>();
      const byId = new Map(kids.map((k) => [String(k._id), k.firstName || ""]));
      const { title, body } = absenceAlertText(students.map((s) => byId.get(s) || ""));
      const n = await notifyUser({
        userId: alert.user,
        kind: "absence",
        key: `absence:${String(alert._id)}`,
        title,
        body,
        url: childAttendanceLink(students),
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
      console.error("[Push absence alert]", (error as Error)?.message);
      count("error");
    }
  }
  return { due: due.length, ...counts };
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
