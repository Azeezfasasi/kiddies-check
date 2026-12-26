import AcademicCalendar from "@/app/server/models/AcademicCalendar";
import Attendance from "@/app/server/models/Attendance";
import { isHolidayOn, isWeekend } from "@/utils/whatsappDelivery";

/**
 * Alert rules shared by every channel (WhatsApp and phone notifications), so they can't drift apart.
 * The timing rules (15-minute wait, 8pm cut-off, quiet hours) are in src/utils/alertTiming.ts.
 */

/** A school day: not a weekend, and not a holiday on the academic calendar. */
export async function isSchoolDay(ymd: string) {
  if (isWeekend(ymd)) return false;
  const from = new Date(Date.parse(`${ymd}T00:00:00Z`) - 3 * 3_600_000);
  const to = new Date(Date.parse(`${ymd}T00:00:00Z`) + 27 * 3_600_000);
  const calendars = await AcademicCalendar.find({ "holidays.date": { $gte: from, $lte: to } }).select("holidays.date").lean<{ holidays?: { date?: Date }[] }[]>();
  return !isHolidayOn(ymd, calendars.flatMap((c) => (c.holidays || []).map((h) => h.date)));
}

/** The attendance record's mark now (null if it was removed). */
export const attendanceStatus = async (attendanceId: unknown) =>
  attendanceId ? ((await Attendance.findById(attendanceId).select("status").lean<{ status?: string } | null>())?.status ?? null) : null;

/** Checked again just before an absence alert goes: is the child still marked absent? */
export const stillMarkedAbsent = async (attendanceId: unknown) => (await attendanceStatus(attendanceId)) === "absent";
