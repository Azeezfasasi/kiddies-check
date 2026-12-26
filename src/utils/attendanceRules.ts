/**
 * Attendance rules with no database: the statuses, the stored day, and when a mark made on a phone
 * counts as made. Shared by the attendance routes, and tested on their own.
 */

export const ATTENDANCE_STATUSES = ["present", "absent", "late"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

/** The stored day for a "YYYY-MM-DD" (or any date): midnight on the server's clock, as attendance always has. */
export function attendanceDay(date: unknown) {
  const d = date ? new Date(String(date)) : new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** The mark's day as YYYY-MM-DD. */
export function attendanceYmd(date: unknown, day: Date) {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? date
    : `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
}

/** When the mark was made on the phone: never in the future, never more than 60 days back. */
export function cleanMarkedAt(v: unknown, now = new Date()) {
  const t = v ? new Date(String(v)).getTime() : NaN;
  if (!Number.isFinite(t)) return now;
  if (t > now.getTime()) return now;
  if (now.getTime() - t > 60 * 86_400_000) return null;
  return new Date(t);
}
