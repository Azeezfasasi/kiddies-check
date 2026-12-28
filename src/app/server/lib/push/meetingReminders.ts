import MeetingBooking from "@/app/server/models/MeetingBooking";
import MeetingDay from "@/app/server/models/MeetingDay";
import Student from "@/app/server/models/Student";
import { notifyUser } from "@/app/server/lib/notifications/notify";
import { notifyEach } from "@/app/server/lib/push/fanout";
import { schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { addDays, localParts, staffOf, zonedToDate } from "@/app/server/lib/staffAttendance";
import {
  announceDay,
  appUrl,
  type BookingDoc,
  bookingTimes,
  contactsFor,
  type DayDoc,
  EMAIL_CONCURRENCY,
  icsFile,
  idOf,
  mapLimit,
  nameOf,
  schoolClock,
  schoolOf,
  sendEmail,
  type StudentDoc,
  whereText,
} from "@/app/server/lib/meetings";
import { reminderEmail } from "@/app/server/templates/meetingEmailTemplates";
import { icsFileName, parentEvent } from "@/utils/meetingCalendar";
import {
  clock12,
  DAY_BEFORE_AT,
  dayBeforeText,
  dayLabel,
  FORMAT_LABELS,
  HOUR_BEFORE_LAST_MIN,
  HOUR_BEFORE_MIN,
  hourBeforeText,
  meetingsLink,
  teacherDayBeforeText,
  toMin,
} from "@/utils/meetings";

/**
 * Parent–teacher meeting alerts that wait for a time, run by the phone notification queue
 * (every few minutes):
 *
 *   when booking opens     parents told again, for a day published before booking opened
 *   17:00 the day before   each parent: their meetings (bell, phone, email with a calendar file);
 *                          each teacher with bookings: how many and when (bell, phone)
 *   an hour before         each parent: that meeting (bell, phone), not for one made or moved in
 *                          the last hour, nor in the last few minutes before it starts
 *
 * Each goes once: the day or booking is marked first, so two runs at once don't both send.
 * Schools with meetings switched off are skipped. Times are the school's own.
 */

type Teacher = { id: string; name: string };
const MIN = 60_000;

/** Booking opened after publishing: the second announcement. */
async function openings(now: Date, deadline: number, scope: object) {
  const due = await MeetingDay.find({ ...scope, status: "published", openAnnounce: "pending", bookingOpensAt: { $lte: now }, bookingClosesAt: { $gt: now } }).limit(20).lean<DayDoc[]>();
  let sent = 0;
  for (const day of due) {
    if (Date.now() > deadline) break;
    if ((await schoolFeatureLevels(String(day.school))).meetings === "off") continue;
    const claimed = await MeetingDay.updateOne({ _id: day._id, openAnnounce: "pending" }, { $set: { openAnnounce: "sent" } });
    if (!claimed.modifiedCount) continue;
    await announceDay(day, { opening: true });
    sent++;
  }
  return sent;
}

/** The evening before: parents (grouped, one alert and email each) and teachers. */
async function dayBefore(day: DayDoc, tz: string, staff: Teacher[]) {
  const cutoff = zonedToDate(addDays(day.date, -1), DAY_BEFORE_AT, tz);
  // Bookings made after the reminder time already had a confirmation that says when
  const bookings = await MeetingBooking.find({ day: day._id, status: "booked", createdAt: { $lte: cutoff } }).lean<BookingDoc[]>();
  if (!bookings.length) return { parents: 0, teachers: 0 };
  const students = await Student.find({ _id: { $in: bookings.map((b) => b.student) } }).select("firstName lastName parent guardian").lean<StudentDoc[]>();
  const studentOf = new Map(students.map((s) => [String(s._id), s]));
  const [contacts, school] = await Promise.all([contactsFor(students), schoolOf(String(day.school))]);
  const teacherName = (b: BookingDoc) => staff.find((t) => t.id === idOf(b.teacher))?.name || "the teacher";
  const schoolId = String(day.school);
  const url = `${appUrl()}${meetingsLink(day._id)}`;

  // Parents: by account, or by the guardian email when there's no account
  const groups = new Map<string, { parent: string; email: string; name: string; bookings: BookingDoc[] }>();
  for (const b of bookings) {
    const s = studentOf.get(String(b.student));
    if (!s) continue;
    const parent = idOf(b.parent) || idOf(s.parent);
    const c = contacts.get(parent);
    const email = c?.email || s.guardian?.email || "";
    const key = c ? parent : email;
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, { parent: c ? parent : "", email, name: c?.name || s.guardian?.name || "", bookings: [] });
    groups.get(key)!.bookings.push(b);
  }
  const list = [...groups.values()];
  const meetingsOf = (g: (typeof list)[number]) => g.bookings.map((b) => ({ teacher: teacherName(b), child: nameOf(studentOf.get(String(b.student))), time: b.time }));
  const formats = new Set(bookings.map((b) => b.format));
  const where = formats.size === 1 && formats.has("online") ? "Online: the link is in each meeting" : `${FORMAT_LABELS[day.format]}${day.format !== "online" && day.location ? ` at ${day.location}` : ""}`;

  // Teachers: how many and when
  const byTeacher = new Map<string, string[]>();
  for (const b of bookings) byTeacher.set(idOf(b.teacher), [...(byTeacher.get(idOf(b.teacher)) || []), b.time].sort());

  await Promise.all([
    notifyEach(list.map((g) => g.parent).filter(Boolean), (p) => ({ kind: "meetings", key: `meetings:day:${String(day._id)}:day-before`, ...dayBeforeText({ date: day.date, meetings: meetingsOf(groups.get(p)!) }), url: meetingsLink(day._id), school: schoolId }), "Push meeting reminder"),
    notifyEach(
      [...byTeacher.keys()].filter((t) => staff.some((s) => s.id === t)),
      (t) => {
        const times = byTeacher.get(t)!;
        return { kind: "meetings", key: `meetings:day:${String(day._id)}:teacher-day-before`, ...teacherDayBeforeText({ date: day.date, count: times.length, first: times[0], last: times[times.length - 1] }), url: meetingsLink(day._id), school: schoolId };
      },
      "Push meeting reminder"
    ),
    mapLimit(list, EMAIL_CONCURRENCY, (g) => {
      const sorted = [...g.bookings].sort((a, b) => a.time.localeCompare(b.time));
      const lines = sorted.map((b) => `${clock12(b.time)}: ${teacherName(b)} about ${studentOf.get(String(b.student))?.firstName || "your child"}${b.format === "online" ? ` (${whereText(day, "online", idOf(b.teacher))})` : ""}`);
      const events = sorted.map((b) =>
        parentEvent({ id: String(b._id), ...bookingTimes(day, b.time, tz), dayTitle: day.title, teacher: teacherName(b), child: nameOf(studentOf.get(String(b.student))), where: whereText(day, b.format, idOf(b.teacher)), note: b.note, url })
      );
      return sendEmail(g.email, reminderEmail({ schoolName: school.name || "Your school", parentName: g.name, title: day.title, dateLabel: dayLabel(day.date), meetings: lines, where, url }), school.email || null, "meeting-reminder", [icsFile(events, icsFileName(day.title, day.date))]);
    }),
  ]);
  return { parents: list.length, teachers: byTeacher.size };
}

/** An hour before each meeting: the parent, by bell and phone. */
async function hourBefore(day: DayDoc, tz: string, now: Date, staff: Teacher[], deadline: number) {
  const nowMin = localParts(tz, now).minutes;
  const from = nowMin + HOUR_BEFORE_LAST_MIN;
  const to = nowMin + HOUR_BEFORE_MIN;
  const times = [] as string[];
  for (let m = from; m <= to && m < 24 * 60; m++) times.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  const bookings = await MeetingBooking.find({ day: day._id, status: "booked", time: { $in: times } }).lean<(BookingDoc & { hourRemindedFor?: string })[]>();
  const students = await Student.find({ _id: { $in: bookings.map((b) => b.student) } }).select("firstName lastName parent").lean<StudentDoc[]>();
  let sent = 0;
  for (const b of bookings) {
    if (Date.now() > deadline) break;
    if (b.hourRemindedFor === b.time) continue;
    const start = zonedToDate(day.date, b.time, tz);
    // Made or moved within the hour: the confirmation just said when
    if (b.updatedAt && new Date(b.updatedAt).getTime() > start.getTime() - HOUR_BEFORE_MIN * MIN) continue;
    const s = students.find((x) => String(x._id) === String(b.student));
    const parent = idOf(b.parent) || idOf(s?.parent);
    if (!parent) continue;
    const claimed = await MeetingBooking.updateOne({ _id: b._id, status: "booked", time: b.time, hourRemindedFor: { $ne: b.time } }, { $set: { hourRemindedFor: b.time } });
    if (!claimed.modifiedCount) continue;
    const online = b.format === "online";
    const text = hourBeforeText({ teacher: staff.find((t) => t.id === idOf(b.teacher))?.name || "the teacher", child: s?.firstName || "", time: b.time, online, place: day.location });
    // Not held for quiet hours: it's about a meeting the parent booked, and is useless later
    await notifyUser({ userId: parent, kind: "meetings", key: `meetings:booking:${String(b._id)}:hour:${b.time}`, ...text, url: meetingsLink(day._id), school: day.school, expiresAt: start, pushAt: null }).catch((error) =>
      console.error("[Meeting hour reminder]", (error as Error)?.message)
    );
    sent++;
  }
  return sent;
}

/** `onlyDays` limits a run to those meeting days (a manual or test run); the queue passes none. */
export async function planMeetingReminders({ now = new Date(), timeBudgetMs = 6_000, onlyDays }: { now?: Date; timeBudgetMs?: number; onlyDays?: string[] } = {}) {
  const deadline = Date.now() + timeBudgetMs;
  const result = { opened: 0, dayBefore: 0, hourBefore: 0 };
  const scope = onlyDays ? { _id: { $in: onlyDays } } : {};

  // Time-critical first (an hour before, then the evening before); a big opening announcement
  // goes last, so it can never hold up a reminder. Days today or tomorrow somewhere in the
  // world (each is checked in its school's time zone)
  const utc = now.toISOString().slice(0, 10);
  const days = await MeetingDay.find({ ...scope, status: "published", date: { $gte: addDays(utc, -1), $lte: addDays(utc, 2) } }).limit(100).lean<DayDoc[]>();
  const staffCache = new Map<string, Teacher[]>();
  for (const day of days) {
    if (Date.now() > deadline) break;
    const schoolId = String(day.school);
    if ((await schoolFeatureLevels(schoolId)).meetings === "off") continue;
    const { tz } = await schoolClock(schoolId);
    const local = localParts(tz, now);
    const startMin = toMin(day.startTime);
    const endMin = toMin(day.endTime);
    const isEve = local.day === addDays(day.date, -1) && local.minutes >= toMin(DAY_BEFORE_AT);
    const isToday = local.day === day.date && local.minutes < endMin;
    if (!isEve && !isToday) continue;
    if (!staffCache.has(schoolId)) staffCache.set(schoolId, await staffOf(schoolId));
    const staff = staffCache.get(schoolId)!;

    // An hour before: only on the day itself (no school meeting starts just after midnight)
    if (isToday && local.minutes >= startMin - HOUR_BEFORE_MIN) result.hourBefore += await hourBefore(day, tz, now, staff, deadline);
    // The evening before (or, if the runner missed the evening, not at all once the day has come)
    if (isEve && !day.dayBeforeSentAt && Date.now() < deadline) {
      const claimed = await MeetingDay.updateOne({ _id: day._id, dayBeforeSentAt: null }, { $set: { dayBeforeSentAt: now } });
      if (claimed.modifiedCount) {
        const r = await dayBefore(day, tz, staff);
        result.dayBefore += r.parents;
      }
    }
  }
  if (Date.now() < deadline) result.opened = await openings(now, deadline, scope);
  return result;
}
