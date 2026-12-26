import mongoose from "mongoose";
import Attendance from "@/app/server/models/Attendance";
import School from "@/app/server/models/School";
import SchoolMember from "@/app/server/models/SchoolMember";
import { onAttendanceMarked } from "@/app/server/lib/whatsapp/alerts";
import { onAttendanceMarkedPush } from "@/app/server/lib/push/alerts";
import { isAcademicAdmin } from "@/utils/roles";
import { lagosDate } from "@/utils/whatsappDelivery";
import { ATTENDANCE_STATUSES, attendanceDay, attendanceYmd, cleanMarkedAt, type AttendanceStatus } from "@/utils/attendanceRules";

export { ATTENDANCE_STATUSES, attendanceDay, attendanceYmd, cleanMarkedAt, type AttendanceStatus };

/**
 * Saving one attendance mark, shared by the single mark (online) and the batch sent when a
 * phone that marked offline gets signal back.
 *
 * - Newest mark wins: each mark carries the time it was made on the phone (`markedAt`). An older
 *   mark that arrives late never overwrites a newer one (for example the office's correction).
 * - Sending the same mark twice changes nothing and emails nobody twice.
 * - Parents are told (email, WhatsApp absence alert) only for today's attendance: a mark that
 *   reaches us on a later day is saved quietly, since "absent today" would be wrong.
 */

const ATTENDANCE_ROLES = ["school-leader", "learning-specialist", "teacher"];

type MarkingUser = { _id: unknown; role?: string; schoolId?: { toString(): string } | null; managedSchools?: { toString(): string }[] | null };

/** Admins and platform academic roles mark anywhere; school staff only in their own school. */
export async function canMarkAttendance(user: MarkingUser, schoolId: string) {
  if (isAcademicAdmin(user.role)) return true;
  if (!ATTENDANCE_ROLES.includes(user.role || "")) return false;
  return (
    (!!user.schoolId && user.schoolId.toString() === schoolId) ||
    (user.role !== "learning-specialist" && !!user.managedSchools?.some((sid) => sid.toString() === schoolId)) ||
    !!(await SchoolMember.exists({ user: user._id, school: schoolId, status: "active" }))
  );
}

export type MarkInput = {
  schoolId: string;
  student: { _id: unknown; firstName?: string; lastName?: string; picture?: string | null; parent?: { email?: string; firstName?: string } | null };
  date: unknown;
  status: AttendanceStatus;
  markedVia: "manual" | "qr-scan";
  note?: string;
  markedAt: Date;
  userId: string;
};

export type MarkOutcome = {
  result: "saved" | "unchanged" | "kept-newer";
  attendance: { _id: unknown; status: string; markedVia?: string; markedAt?: Date } | null;
  ymd: string;
  /** Whether the parent should hear about it (today's attendance, and something changed) */
  notify: boolean;
  whatsapp: { correctionAvailable: boolean };
};

export async function saveMark(m: MarkInput): Promise<MarkOutcome> {
  const day = attendanceDay(m.date);
  const ymd = attendanceYmd(m.date, day);
  const key = { student: m.student._id, school: m.schoolId, date: day };
  const existing = await Attendance.findOne(key).select("status markedVia markedAt updatedAt").lean<{ _id: unknown; status: string; markedVia?: string; markedAt?: Date; updatedAt?: Date } | null>();
  const existingAt = existing ? existing.markedAt || existing.updatedAt || null : null;

  // A newer mark is already saved: keep it
  if (existing && existingAt && existingAt.getTime() > m.markedAt.getTime()) {
    return { result: "kept-newer", attendance: existing, ymd, notify: false, whatsapp: { correctionAvailable: false } };
  }
  // The same mark again (a repeat send): nothing to change, nobody to tell
  if (existing && existing.status === m.status && (existing.markedVia || "manual") === m.markedVia) {
    if (!existing.markedAt || existing.markedAt.getTime() < m.markedAt.getTime()) await Attendance.updateOne({ _id: existing._id }, { $set: { markedAt: m.markedAt } });
    return { result: "unchanged", attendance: existing, ymd, notify: false, whatsapp: { correctionAvailable: false } };
  }

  let attendance;
  try {
    attendance = await Attendance.findOneAndUpdate(
      // Only replace a record that is still older than this mark (two sends at once can't undo a newer one)
      existing ? { _id: existing._id, $or: [{ markedAt: { $exists: false } }, { markedAt: { $lte: m.markedAt } }] } : key,
      { status: m.status, markedBy: m.userId, markedVia: m.markedVia, note: m.note || "", markedAt: m.markedAt },
      { upsert: !existing, new: true, setDefaultsOnInsert: true }
    );
  } catch (error) {
    // Two first marks at the same moment: the other one won the insert; try once more against it
    if ((error as { code?: number })?.code === 11000) return saveMark(m);
    throw error;
  }
  if (!attendance) {
    const now = await Attendance.findOne(key).select("status markedVia markedAt").lean<{ _id: unknown; status: string; markedVia?: string; markedAt?: Date } | null>();
    return { result: "kept-newer", attendance: now, ymd, notify: false, whatsapp: { correctionAvailable: false } };
  }

  // WhatsApp absence alert (or the chance to correct one that already went). Today only; never blocks attendance.
  let whatsapp = { correctionAvailable: false };
  try {
    whatsapp = await onAttendanceMarked({ schoolId: m.schoolId, studentId: String(m.student._id), attendanceId: attendance._id, status: m.status, ymd });
  } catch (waError) {
    console.error("[Attendance WhatsApp]", (waError as Error)?.message);
  }
  // Absence alert under the parent's bell and on their phone (separate from WhatsApp). Never blocks attendance.
  try {
    await onAttendanceMarkedPush({ schoolId: m.schoolId, studentId: String(m.student._id), attendanceId: attendance._id, status: m.status, ymd });
  } catch (pushError) {
    console.error("[Attendance push alert]", (pushError as Error)?.message);
  }
  return { result: "saved", attendance, ymd, notify: ymd === lagosDate(), whatsapp };
}

/** The parent's attendance email (only for today's marks). Never throws. */
export async function emailParent(m: MarkInput, schoolName?: string) {
  const parent = m.student.parent;
  if (!parent?.email) return;
  try {
    const name = schoolName || (await School.findById(m.schoolId).select("name").lean<{ name?: string } | null>())?.name || "School";
    // Loaded only when an email goes out, so reading attendance doesn't load the email service
    const { sendAttendanceNotificationToParent } = await import("@/app/server/utils/emailService");
    await sendAttendanceNotificationToParent(parent.email, parent.firstName || "Parent", `${m.student.firstName} ${m.student.lastName}`, m.student.picture || null, m.status, name, m.markedAt);
  } catch (emailError) {
    console.error("[Attendance Email Error]", (emailError as Error)?.message);
  }
}

export const isValidId = (v: unknown): v is string => typeof v === "string" && mongoose.isValidObjectId(v);
