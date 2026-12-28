import mongoose from "mongoose";
import Class from "@/app/server/models/Class";
import MeetingBooking from "@/app/server/models/MeetingBooking";
import MeetingDay from "@/app/server/models/MeetingDay";
import School from "@/app/server/models/School";
import Student from "@/app/server/models/Student";
import Subject from "@/app/server/models/Subject";
import User from "@/app/server/models/User";
import { isMemberAs } from "@/app/server/lib/health";
import { allowedAt, type GateMode, schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { addDays, getSettings, localParts, staffOf, zonedToDate } from "@/app/server/lib/staffAttendance";
import { notifyEach, runAfterResponse } from "@/app/server/lib/push/fanout";
import { sendEmailViaBrevo } from "@/app/server/utils/brevoEmailService";
import { bookingEmail, cancelledEmail, dayCancelledEmail, meetingDayEmail, type MeetingEmail, notesEmail, nudgeEmail } from "@/app/server/templates/meetingEmailTemplates";
import { featureMessage } from "@/utils/schoolFeatures";
import { type CalEvent, icsFileName, meetingIcs, parentEvent } from "@/utils/meetingCalendar";
import {
  type Block,
  bookingCancelledText,
  bookingConfirmedText,
  bookingFormat,
  bookingOpenText,
  bookingState,
  type BookingFormat,
  clock12,
  dayCancelledText,
  dayLabel,
  daySlots,
  FORMAT_LABELS,
  isBlocked,
  type MeetingFormat,
  MeetingInputError,
  meetingsLink,
  type MeetingOutcome,
  notesText,
  nudgeText,
  RECORD_DAYS,
  type DayStatus,
} from "@/utils/meetings";

/**
 * Parent–teacher meetings, server side. Who can do what:
 *   - school leaders and learning specialists of the school (and KiddiesCheck admins): create,
 *     edit, publish and cancel meeting days; see every booking; book, move or cancel for a parent
 *   - teachers: see their own list for each day they take part in; block out times they're not
 *     free; set their online meeting link
 *   - parents: book a slot with their child's class teacher and subject teachers, and change or
 *     cancel it until booking closes
 * After each meeting the teacher records whether the family came and writes notes; leaders and
 * learning specialists can record whether the family came. The parent sees both.
 * Other staff (bursars, support) don't see meetings.
 */

type MeetingUser = {
  _id: unknown;
  role?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  schoolId?: unknown;
  managedSchools?: unknown[];
} | null | undefined;

export type MeetingWho = "admin" | "leader" | "specialist" | "teacher" | "parent";

export type MeetingAccess =
  | { ok: true; who: MeetingWho; manages: boolean; canWrite: boolean; status?: undefined; message?: undefined }
  | { ok: false; status: number; message: string; who?: undefined };

export type OkAccess = Extract<MeetingAccess, { ok: true }>;

/** A request the rules refuse, with the HTTP status to answer with (409 for a clash). */
export class MeetingRefusal extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

export async function meetingAccess(user: MeetingUser, schoolId: unknown, mode: GateMode): Promise<MeetingAccess> {
  if (!user) return { ok: false, status: 401, message: "Sign in first" };
  if (typeof schoolId !== "string" || !mongoose.isValidObjectId(schoolId)) return { ok: false, status: 400, message: "Choose a school first" };

  let who: MeetingWho;
  if (user.role === "admin") who = "admin";
  else if (user.role === "school-leader" && (await isMemberAs(user, schoolId, "school-leader"))) who = "leader";
  else if (user.role === "learning-specialist" && (await isMemberAs(user, schoolId, "learning-specialist"))) who = "specialist";
  else if (user.role === "teacher" && (await isMemberAs(user, schoolId, "teacher"))) who = "teacher";
  else if (user.role === "parent") who = "parent";
  else return { ok: false, status: 403, message: "Parent–teacher meetings are for the school's leaders, teachers and parents" };

  const level = (await schoolFeatureLevels(schoolId)).meetings;
  if (!allowedAt(user, "meetings", level, mode)) return { ok: false, status: 403, message: featureMessage("meetings", level) };
  const canWrite = allowedAt(user, "meetings", level, "write");
  return { ok: true, who, manages: who === "admin" || who === "leader" || who === "specialist", canWrite };
}

// ---- Shapes from the database ---------------------------------------------------------------

export type TeacherSetting = { teacher: unknown; blocked?: Block[]; onlineLink?: string; away?: boolean };

export type DayDoc = {
  _id: unknown;
  school: unknown;
  title: string;
  description?: string;
  date: string;
  startTime: string;
  endTime: string;
  slotMinutes: number;
  gapMinutes?: number;
  format: MeetingFormat;
  location?: string;
  onlineLink?: string;
  classes?: unknown[];
  teacherMode?: "all" | "chosen";
  teachers?: unknown[];
  teacherSettings?: TeacherSetting[];
  bookingOpensAt: Date;
  bookingClosesAt: Date;
  status: DayStatus;
  publishedAt?: Date | null;
  cancelledAt?: Date | null;
  openAnnounce?: "none" | "pending" | "sent";
  dayBeforeSentAt?: Date | null;
  nudgedAt?: Date | null;
  createdBy?: unknown;
  createdAt?: Date;
};

export type BookingDoc = {
  _id: unknown;
  school: unknown;
  day: unknown;
  teacher: unknown;
  time: string;
  student: unknown;
  parent?: unknown;
  format: BookingFormat;
  note?: string;
  status: "booked" | "cancelled";
  bookedBy: unknown;
  cancelledAt?: Date | null;
  cancelledBy?: unknown;
  outcome?: MeetingOutcome | "";
  outcomeAt?: Date | null;
  outcomeBy?: unknown;
  teacherNotes?: string;
  notesAt?: Date | null;
  notesEditedAt?: Date | null;
  notesToldAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
};

export type StudentDoc = {
  _id: unknown;
  firstName?: string;
  lastName?: string;
  school: unknown;
  class?: unknown;
  parent?: unknown;
  isActive?: boolean;
  guardian?: { name?: string; email?: string } | null;
};

export const idOf = (v: unknown) => (v && typeof v === "object" && "_id" in v ? String((v as { _id: unknown })._id) : v ? String(v) : "");
export const nameOf = (p?: { firstName?: string; lastName?: string } | null) => `${p?.firstName || ""} ${p?.lastName || ""}`.trim();

export async function schoolClock(schoolId: string) {
  const tz = (await getSettings(schoolId)).timezone;
  return { tz, today: localParts(tz).day, at: (day: string, time: string) => zonedToDate(day, time, tz) };
}

/** The day has ended (the last meeting is over). */
export const dayOver = (day: Pick<DayDoc, "date" | "endTime">, tz: string, now = new Date()) => now >= zonedToDate(day.date, day.endTime, tz);

// ---- Who meets whom -------------------------------------------------------------------------

/** For each class: its teachers, with what they are to the class ("Class teacher", "Maths", ...). */
export type TeacherMap = Map<string, Map<string, string[]>>;

export async function teacherMap(schoolId: string): Promise<TeacherMap> {
  const [classes, subjects] = await Promise.all([
    Class.find({ school: schoolId }).select("classTeacher").lean<{ _id: unknown; classTeacher?: unknown }[]>(),
    Subject.find({ school: schoolId, teacher: { $ne: null } }).select("name teacher classes").lean<{ name?: string; teacher?: unknown; classes?: unknown[] }[]>(),
  ]);
  const map: TeacherMap = new Map();
  const add = (classId: string, teacherId: string, role: string) => {
    if (!map.has(classId)) map.set(classId, new Map());
    const roles = map.get(classId)!;
    const list = roles.get(teacherId) || [];
    if (!list.includes(role)) list.push(role);
    roles.set(teacherId, list);
  };
  for (const c of classes) if (c.classTeacher) add(String(c._id), String(c.classTeacher), "Class teacher");
  for (const s of subjects) for (const c of s.classes || []) add(String(c), String(s.teacher), s.name || "Subject teacher");
  // The class teacher first, then subjects in name order
  for (const roles of map.values()) for (const [t, list] of roles) roles.set(t, list.sort((a, b) => (a === "Class teacher" ? -1 : b === "Class teacher" ? 1 : a.localeCompare(b))));
  return map;
}

export const inScope = (day: Pick<DayDoc, "classes">, classId: unknown) => !day.classes?.length || day.classes.some((c) => String(c) === idOf(classId));

const chosen = (day: Pick<DayDoc, "teacherMode" | "teachers">, teacherId: string) => day.teacherMode !== "chosen" || (day.teachers || []).some((t) => String(t) === teacherId);

export const settingOf = (day: Pick<DayDoc, "teacherSettings">, teacherId: string): TeacherSetting =>
  (day.teacherSettings || []).find((s) => String(s.teacher) === teacherId) || { teacher: teacherId, blocked: [], onlineLink: "", away: false };

/** A child's teachers who take part in the day (away teachers included, marked by the caller). */
export function childTeachers(day: DayDoc, map: TeacherMap, classId: unknown, staffIds: Set<string>) {
  if (!inScope(day, classId)) return [];
  const roles = map.get(idOf(classId));
  if (!roles) return [];
  return [...roles.entries()].filter(([t]) => staffIds.has(t) && chosen(day, t)).map(([id, list]) => ({ id, roles: list }));
}

/** Every teacher taking part in the day, with their roles across its classes. */
export function dayTeachers(day: DayDoc, map: TeacherMap, staffIds: Set<string>) {
  const out = new Map<string, Set<string>>();
  for (const [classId, roles] of map) {
    if (!inScope(day, classId)) continue;
    for (const [t, list] of roles) {
      if (!staffIds.has(t) || !chosen(day, t)) continue;
      if (!out.has(t)) out.set(t, new Set());
      list.forEach((r) => out.get(t)!.add(r));
    }
  }
  // Chosen teachers who aren't assigned to a class in the day still show (they'll have no bookings)
  if (day.teacherMode === "chosen") for (const t of day.teachers || []) if (staffIds.has(String(t)) && !out.has(String(t))) out.set(String(t), new Set());
  return out;
}

/** The slots a parent can book with a teacher: the day's slots less the times they blocked out. */
export function teacherSlots(day: DayDoc, teacherId: string) {
  const s = settingOf(day, teacherId);
  return daySlots({ startTime: day.startTime, endTime: day.endTime, slotMinutes: day.slotMinutes, gapMinutes: day.gapMinutes || 0 }).map((slot) => ({
    ...slot,
    blocked: !!s.away || isBlocked(slot, s.blocked || []),
  }));
}

/** When a meeting at this time really starts and ends (the day's times are at the school). */
export const bookingTimes = (day: DayDoc, time: string, tz: string) => ({ startsAt: zonedToDate(day.date, time, tz).toISOString(), endsAt: zonedToDate(day.date, slotEnd(day, time), tz).toISOString() });

export const slotEnd = (day: DayDoc, time: string) => daySlots({ startTime: day.startTime, endTime: day.endTime, slotMinutes: day.slotMinutes, gapMinutes: day.gapMinutes || 0 }).find((s) => s.time === time)?.end || time;

// ---- Booking rules --------------------------------------------------------------------------

type BookingRequest = {
  day: DayDoc;
  student: StudentDoc;
  teacherId: string;
  time: string;
  format: unknown;
  note: unknown;
  actor: { _id: unknown };
  access: OkAccess;
  tz: string;
  /** Moving an existing booking: it doesn't clash with itself */
  existing?: BookingDoc;
};

/** Who may book (or change) for this child on this day, now. Throws MeetingRefusal if not. */
export function checkWindow(day: DayDoc, access: OkAccess, tz: string, now = new Date()) {
  if (!access.canWrite) throw new MeetingRefusal("Meetings are view-only for your school right now", 403);
  const state = bookingState(day, now);
  if (day.status === "cancelled") throw new MeetingRefusal("This meeting day has been cancelled");
  if (day.status === "draft") throw new MeetingRefusal("This meeting day hasn't been published yet");
  if (dayOver(day, tz, now)) throw new MeetingRefusal("This meeting day is over");
  if (access.who === "parent") {
    if (state === "not-open") throw new MeetingRefusal("Booking hasn't opened yet");
    if (state === "closed") throw new MeetingRefusal("Booking has closed. Please contact the school to change your meetings");
  } else if (!access.manages) {
    throw new MeetingRefusal("Only school leaders and learning specialists can book for a parent", 403);
  }
}

/** Checks a booking (new or moved) against the day, the child's teachers and the teacher's times. */
export async function checkBooking(r: BookingRequest) {
  const schoolId = String(r.day.school);
  checkWindow(r.day, r.access, r.tz);
  if (String(r.student.school) !== schoolId || r.student.isActive === false) throw new MeetingRefusal("Pupil not found", 404);
  if (r.access.who === "parent" && idOf(r.student.parent) !== String(r.actor._id)) throw new MeetingRefusal("Pupil not found", 404);
  if (!inScope(r.day, r.student.class)) throw new MeetingRefusal(`${r.student.firstName || "This pupil"}'s class isn't taking part in this meeting day`);

  const [map, staff] = await Promise.all([teacherMap(schoolId), staffOf(schoolId)]);
  const teachers = childTeachers(r.day, map, r.student.class, new Set(staff.map((s) => s.id)));
  if (!teachers.some((t) => t.id === r.teacherId)) throw new MeetingRefusal(`That teacher doesn't teach ${r.student.firstName || "this pupil"}, or isn't taking part`);
  const slot = teacherSlots(r.day, r.teacherId).find((s) => s.time === r.time);
  if (!slot) throw new MeetingInputError("Choose one of the times shown");
  if (slot.blocked && !(r.existing && r.existing.time === r.time && idOf(r.existing.teacher) === r.teacherId)) throw new MeetingRefusal("The teacher isn't free at that time: choose another");

  const note = String(r.note ?? "").trim().replace(/\s+/g, " ").slice(0, 300);
  return { format: bookingFormat(r.day.format, r.format), note, teacherName: staff.find((s) => s.id === r.teacherId)?.name || "the teacher" };
}

/** Turns a duplicate-key error from the booking indexes into words. */
export function clashMessage(error: unknown, childName: string) {
  const e = error as { code?: number; keyPattern?: Record<string, number> };
  if (e?.code !== 11000) return null;
  const k = e.keyPattern || {};
  if (k.student) return `${childName || "This pupil"} already has a meeting with this teacher on this day: change that one instead`;
  if (k.parent) return "You already have a meeting at that time: choose another time";
  return "That time has just been taken: choose another";
}

// ---- Shapes for the pages -------------------------------------------------------------------

export const when = (at: Date | string, tz: string) =>
  new Date(at).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz }).replace(/\s([ap]m)$/i, (_, m) => m.toLowerCase());

export function dayShape(day: DayDoc, tz: string, o: { forParent?: boolean; now?: Date } = {}) {
  return {
    id: String(day._id),
    schoolId: String(day.school),
    title: day.title,
    description: day.description || "",
    date: day.date,
    dateLabel: dayLabel(day.date),
    startTime: day.startTime,
    endTime: day.endTime,
    slotMinutes: day.slotMinutes,
    gapMinutes: day.gapMinutes || 0,
    format: day.format,
    location: day.location || "",
    // The link is given to parents with each online booking, not on the day
    onlineLink: o.forParent ? "" : day.onlineLink || "",
    classes: o.forParent ? [] : (day.classes || []).map(String),
    teacherMode: day.teacherMode || "all",
    teachers: o.forParent ? [] : (day.teachers || []).map(String),
    bookingOpensAt: day.bookingOpensAt,
    bookingClosesAt: day.bookingClosesAt,
    opensLabel: when(day.bookingOpensAt, tz),
    closesLabel: when(day.bookingClosesAt, tz),
    status: day.status,
    state: bookingState(day, o.now),
    over: dayOver(day, tz, o.now),
    timeZone: tz,
  };
}

export const whereText = (day: DayDoc, format: BookingFormat, teacherId: string) => {
  if (format === "online") {
    const link = settingOf(day, teacherId).onlineLink || day.onlineLink;
    return link ? `Online: ${link}` : "Online (the school will send the link)";
  }
  return day.location ? `In person at ${day.location}` : "In person at the school";
};

// ---- Alerts ---------------------------------------------------------------------------------

export const EMAIL_CONCURRENCY = 5;
export const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");

export async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<unknown>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++];
        await fn(item).catch((error) => console.error("[Meeting email]", (error as Error)?.message));
      }
    })
  );
}

export type EmailFile = { name: string; content: string };
/** A calendar file to attach to an email. */
export const icsFile = (events: CalEvent[], name: string): EmailFile => ({ name, content: Buffer.from(meetingIcs(events), "utf8").toString("base64") });

export async function sendEmail(to: string, content: MeetingEmail, replyTo: string | null, tag: string, files: EmailFile[] = []) {
  if (!to) return;
  const r = await sendEmailViaBrevo({ to, subject: content.subject, htmlContent: content.html, textContent: content.text, replyTo, tags: ["meetings", tag], attachment: files.length ? files : null });
  if (r && (r as { success?: boolean }).success === false) console.warn("[Meeting email] not sent:", (r as { error?: string }).error);
}

export const schoolOf = async (schoolId: string) => (await School.findById(schoolId).select("name email").lean<{ name?: string; email?: string } | null>()) || {};

/** Where a parent is reached: their account (bell, phone, email), else the guardian email on the pupil. */
export async function contactsFor(students: StudentDoc[]) {
  const parentIds = [...new Set(students.map((s) => idOf(s.parent)).filter(Boolean))];
  const users = await User.find({ _id: { $in: parentIds }, isActive: { $ne: false } }).select("firstName lastName email").lean<{ _id: unknown; firstName?: string; lastName?: string; email?: string }[]>();
  return new Map(users.map((u) => [String(u._id), { name: nameOf(u), email: u.email || "" }]));
}

/**
 * A day is published: each parent of a child in the classes taking part gets one bell entry,
 * phone notification and email (naming their children). Parents without an account aren't
 * told here: they can't book online. With opening, it's the second alert, when booking opens
 * (for a day published before booking opened).
 */
export async function announceDay(day: DayDoc, o: { opening?: boolean } = {}) {
  const schoolId = String(day.school);
  const filter: Record<string, unknown> = { school: schoolId, isActive: { $ne: false }, parent: { $ne: null } };
  if (day.classes?.length) filter.class = { $in: day.classes };
  const [students, school, { tz }] = await Promise.all([Student.find(filter).select("firstName lastName parent").lean<StudentDoc[]>(), schoolOf(schoolId), schoolClock(schoolId)]);
  const byParent = new Map<string, StudentDoc[]>();
  for (const s of students) {
    const p = idOf(s.parent);
    if (!byParent.has(p)) byParent.set(p, []);
    byParent.get(p)!.push(s);
  }
  const contacts = await contactsFor(students);
  const parents = [...byParent.keys()].filter((p) => contacts.has(p));
  const later = !o.opening && new Date(day.bookingOpensAt) > new Date();

  const push = notifyEach(
    parents,
    (p) => ({
      kind: "meetings",
      key: `meetings:day:${String(day._id)}:${o.opening ? "open" : "published"}`,
      ...bookingOpenText({ title: o.opening ? `Booking open: ${day.title}` : day.title, date: day.date, children: byParent.get(p)!.map((s) => s.firstName || ""), opensAt: day.bookingOpensAt, timeZone: tz }),
      url: meetingsLink(day._id),
      school: schoolId,
    }),
    "Push meeting day"
  );
  const facts = {
    schoolName: school.name || "Your school",
    title: day.title,
    dateLabel: dayLabel(day.date),
    hours: `${clock12(day.startTime)} to ${clock12(day.endTime)}`,
    where: `${FORMAT_LABELS[day.format]}${day.format !== "online" && day.location ? ` at ${day.location}` : ""}`,
    description: day.description || "",
  };
  const email = mapLimit(parents, EMAIL_CONCURRENCY, async (p) => {
    const c = contacts.get(p)!;
    const content = meetingDayEmail({
      ...facts,
      parentName: c.name,
      children: byParent.get(p)!.map(nameOf),
      opensLabel: later ? when(day.bookingOpensAt, tz) : null,
      closesLabel: when(day.bookingClosesAt, tz),
      url: `${appUrl()}${meetingsLink(day._id)}`,
    });
    await sendEmail(c.email, content, school.email || null, o.opening ? "meeting-booking-open" : "meeting-day");
  });
  const [r] = await Promise.all([push, email]);
  return { parents: parents.length, push: r };
}

type BookingAlert = { booking: BookingDoc; day: DayDoc; student: StudentDoc; teacherName: string; change: "booked" | "moved" | "booked-by-school" | "cancelled" };

/** Tells the child's parent about one booking: bell, phone and email (or the guardian email if there's no account). */
export async function notifyBooking(o: BookingAlert) {
  const schoolId = String(o.day.school);
  const parent = idOf(o.booking.parent) || idOf(o.student.parent);
  const [school, contacts, { tz }] = await Promise.all([schoolOf(schoolId), contactsFor(parent ? [{ ...o.student, parent }] : []), schoolClock(schoolId)]);
  const contact = contacts.get(parent);
  const child = nameOf(o.student);
  const childFirst = o.student.firstName || child;
  const url = meetingsLink(o.day._id);
  const cancelled = o.change === "cancelled";
  const text = cancelled
    ? bookingCancelledText({ teacher: o.teacherName, child: childFirst, date: o.day.date, time: o.booking.time, byStaff: true })
    : bookingConfirmedText({ teacher: o.teacherName, child: childFirst, date: o.day.date, time: o.booking.time, changed: o.change === "moved", byStaff: o.change === "booked-by-school" });

  const push = contact
    ? notifyEach([parent], () => ({ kind: "meetings", key: `meetings:booking:${String(o.booking._id)}:${o.change}:${Date.now()}`, ...text, url, school: schoolId }), "Push meeting booking")
    : null;
  const facts = {
    schoolName: school.name || "Your school",
    parentName: contact?.name || o.student.guardian?.name || "",
    title: o.day.title,
    dateLabel: dayLabel(o.day.date),
    slot: `${clock12(o.booking.time)} to ${clock12(slotEnd(o.day, o.booking.time))}`,
    teacher: o.teacherName,
    child,
    url: `${appUrl()}${url}`,
  };
  const content = cancelled
    ? cancelledEmail(facts)
    : bookingEmail({ ...facts, change: o.change as "booked" | "moved" | "booked-by-school", where: whereText(o.day, o.booking.format, idOf(o.booking.teacher)), note: o.booking.note });
  // Booked or moved: the calendar file comes with it (the same id, so a moved meeting replaces the old one)
  const where = whereText(o.day, o.booking.format, idOf(o.booking.teacher));
  const files = cancelled
    ? []
    : [icsFile([parentEvent({ id: String(o.booking._id), ...bookingTimes(o.day, o.booking.time, tz), dayTitle: o.day.title, teacher: o.teacherName, child, where, note: o.booking.note, url: facts.url })], icsFileName(`Meeting ${o.teacherName}`, o.day.date))];
  const email = sendEmail(contact?.email || o.student.guardian?.email || "", content, school.email || null, cancelled ? "meeting-cancelled" : "meeting-booked", files);
  await Promise.all([push, email]);
}

export function notifyBookingLater(o: BookingAlert) {
  runAfterResponse("Meeting booking alert", () => notifyBooking(o));
}

/** The day was cancelled: each parent with a booking is told once, listing their meetings. */
export async function notifyDayCancelled(day: DayDoc, bookings: BookingDoc[], reason = "") {
  if (!bookings.length) return;
  const schoolId = String(day.school);
  const [students, staff, school] = await Promise.all([
    Student.find({ _id: { $in: bookings.map((b) => b.student) } }).select("firstName lastName parent guardian").lean<StudentDoc[]>(),
    staffOf(schoolId),
    schoolOf(schoolId),
  ]);
  const studentById = new Map(students.map((s) => [String(s._id), s]));
  const contacts = await contactsFor(students);
  // Group by who is told: the parent account, else the guardian email
  const groups = new Map<string, { parent: string; email: string; name: string; lines: string[] }>();
  for (const b of [...bookings].sort((a, b) => a.time.localeCompare(b.time))) {
    const s = studentById.get(String(b.student));
    if (!s) continue;
    const parent = idOf(b.parent) || idOf(s.parent);
    const c = contacts.get(parent);
    const email = c?.email || s.guardian?.email || "";
    const key = c ? parent : email;
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, { parent: c ? parent : "", email, name: c?.name || s.guardian?.name || "", lines: [] });
    groups.get(key)!.lines.push(`${clock12(b.time)}: ${staff.find((t) => t.id === String(b.teacher))?.name || "Teacher"} about ${s.firstName || nameOf(s)}`);
  }
  const list = [...groups.values()];
  const text = dayCancelledText({ title: day.title, date: day.date });
  await Promise.all([
    notifyEach(list.map((g) => g.parent).filter(Boolean), () => ({ kind: "meetings", key: `meetings:day:${String(day._id)}:cancelled`, ...text, url: meetingsLink(day._id), school: schoolId }), "Push meeting day cancelled"),
    mapLimit(list, EMAIL_CONCURRENCY, (g) =>
      sendEmail(g.email, dayCancelledEmail({ schoolName: school.name || "Your school", parentName: g.name, title: day.title, dateLabel: dayLabel(day.date), meetings: g.lines, reason, url: `${appUrl()}${meetingsLink(day._id)}` }), school.email || null, "meeting-day-cancelled")
    ),
  ]);
}

export const loadDay = async (id: string) => (mongoose.isValidObjectId(id) ? MeetingDay.findById(id).lean<DayDoc | null>() : null);
export const bookedOn = (dayId: unknown) => MeetingBooking.find({ day: dayId, status: "booked" }).lean<BookingDoc[]>();

/** The classes and teachers chosen must belong to the school. Returns a message, or null. */
export async function checkRefs(schoolId: string, classIds: string[], teacherIds: string[]) {
  if (classIds.length && (await Class.countDocuments({ _id: { $in: classIds }, school: schoolId })) !== classIds.length) return "Check the classes: one isn't at this school";
  if (teacherIds.length) {
    const staff = new Set((await staffOf(schoolId)).map((s) => s.id));
    if (teacherIds.some((t) => !staff.has(idOf(t)))) return "Check the teachers: one isn't on this school's staff";
  }
  return null;
}

/** Parents with a child in the day's classes and no booking for that child yet, with those children. */
export async function familiesNotBooked(day: DayDoc) {
  const filter: Record<string, unknown> = { school: day.school, isActive: { $ne: false }, parent: { $ne: null } };
  if (day.classes?.length) filter.class = { $in: day.classes };
  const [students, booked] = await Promise.all([Student.find(filter).select("firstName lastName parent").lean<StudentDoc[]>(), MeetingBooking.distinct("student", { day: day._id, status: "booked" })]);
  const done = new Set(booked.map(String));
  const byParent = new Map<string, StudentDoc[]>();
  for (const s of students) {
    if (done.has(String(s._id))) continue;
    const p = idOf(s.parent);
    if (!byParent.has(p)) byParent.set(p, []);
    byParent.get(p)!.push(s);
  }
  return byParent;
}

/** A leader reminds families who haven't booked: bell, phone and email, once per parent. */
export async function nudgeFamilies(day: DayDoc) {
  const schoolId = String(day.school);
  const byParent = await familiesNotBooked(day);
  const [contacts, school, { tz }] = await Promise.all([contactsFor([...byParent.values()].flat()), schoolOf(schoolId), schoolClock(schoolId)]);
  const parents = [...byParent.keys()].filter((p) => contacts.has(p));
  const closesLabel = when(day.bookingClosesAt, tz);
  const stamp = Date.now();
  await Promise.all([
    notifyEach(
      parents,
      (p) => ({ kind: "meetings", key: `meetings:day:${String(day._id)}:nudge:${stamp}`, ...nudgeText({ title: day.title, children: byParent.get(p)!.map((s) => s.firstName || ""), closesLabel }), url: meetingsLink(day._id), school: schoolId }),
      "Push meeting nudge"
    ),
    mapLimit(parents, EMAIL_CONCURRENCY, (p) =>
      sendEmail(
        contacts.get(p)!.email,
        nudgeEmail({ schoolName: school.name || "Your school", parentName: contacts.get(p)!.name, title: day.title, dateLabel: dayLabel(day.date), hours: `${clock12(day.startTime)} to ${clock12(day.endTime)}`, children: byParent.get(p)!.map(nameOf), closesLabel, url: `${appUrl()}${meetingsLink(day._id)}` }),
        school.email || null,
        "meeting-nudge"
      )
    ),
  ]);
  return { parents: parents.length };
}

// ---- After the meeting ----------------------------------------------------------------------

/** Recorded: whether the family came, or the teacher's notes. A recorded meeting can't be moved or cancelled. */
export const isRecorded = (b: Pick<BookingDoc, "outcome" | "teacherNotes">) => !!b.outcome || !!b.teacherNotes;
export const RECORDED_MESSAGE = "This meeting has already been recorded, so it can't be moved or cancelled";

/** Why the meeting can't be recorded now, or null: from when it starts until RECORD_DAYS after the day. */
export function recordRefusal(day: DayDoc, b: Pick<BookingDoc, "status" | "time">, tz: string, now = new Date()) {
  if (day.status === "cancelled" || b.status !== "booked") return "This meeting was cancelled";
  if (day.status !== "published") return "This meeting day hasn't been published";
  if (now < zonedToDate(day.date, b.time, tz)) return "You can record the meeting once it has started";
  if (now >= zonedToDate(addDays(day.date, RECORD_DAYS + 1), "00:00", tz)) return `Meetings can be recorded for ${RECORD_DAYS} days after the meeting day`;
  return null;
}

/** The first time a teacher writes notes: the parent is told (bell, phone and email), once. */
export async function notifyNotes(o: { booking: BookingDoc; day: DayDoc; student: StudentDoc; teacherName: string }) {
  const claimed = await MeetingBooking.updateOne({ _id: o.booking._id, notesToldAt: null, teacherNotes: { $ne: "" } }, { $set: { notesToldAt: new Date() } });
  if (!claimed.modifiedCount) return;
  const schoolId = String(o.day.school);
  const parent = idOf(o.booking.parent) || idOf(o.student.parent);
  const [school, contacts] = await Promise.all([schoolOf(schoolId), contactsFor(parent ? [{ ...o.student, parent }] : [])]);
  const contact = contacts.get(parent);
  const child = nameOf(o.student);
  const url = meetingsLink(o.day._id);
  const push = contact
    ? notifyEach([parent], () => ({ kind: "meetings", key: `meetings:booking:${String(o.booking._id)}:notes`, ...notesText({ teacher: o.teacherName, child, date: o.day.date }), url, school: schoolId }), "Push meeting notes")
    : null;
  const content = notesEmail({ schoolName: school.name || "Your school", parentName: contact?.name || o.student.guardian?.name || "", title: o.day.title, dateLabel: dayLabel(o.day.date), teacher: o.teacherName, child, url: `${appUrl()}${url}` });
  await Promise.all([push, sendEmail(contact?.email || o.student.guardian?.email || "", content, school.email || null, "meeting-notes")]);
}
