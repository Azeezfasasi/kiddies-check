/**
 * Parent–teacher meetings (PTA meeting, open day, consultation evening): shared shapes, checks,
 * slot maths and words, used by the server and the dashboard. Pure functions only, so tests can
 * import this file directly.
 *
 * A meeting day has a date, a start and end time and a slot length. Every teacher taking part
 * gets the same slots ("09:00", "09:15", ...), less any times they've blocked out. A parent
 * books one slot per child per teacher. Times are wall-clock times at the school.
 */

export const FORMATS = ["in-person", "online", "both"] as const;
export type MeetingFormat = (typeof FORMATS)[number];
export const FORMAT_LABELS: Record<MeetingFormat, string> = { "in-person": "In person", online: "Online", both: "In person or online" };
/** What a single booking is: a day that is "both" lets the parent choose. */
export type BookingFormat = "in-person" | "online";

export const DAY_STATUSES = ["draft", "published", "cancelled"] as const;
export type DayStatus = (typeof DAY_STATUSES)[number];

export const SLOT_MINUTES = { min: 5, max: 60 } as const;
export const GAP_MINUTES = { min: 0, max: 30 } as const;
export const MAX_SLOTS = 96;

export class MeetingInputError extends Error {}

export const isTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
/** A real calendar date ("2027-02-30" is not). */
export function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
export const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export type DayTimes = { startTime: string; endTime: string; slotMinutes: number; gapMinutes: number };
export type Slot = { time: string; end: string };

/** The day's slots: from the start time, each slot then the gap, until the next slot wouldn't end in time. */
export function daySlots(d: DayTimes): Slot[] {
  const out: Slot[] = [];
  const end = toMin(d.endTime);
  for (let m = toMin(d.startTime); m + d.slotMinutes <= end && out.length < MAX_SLOTS; m += d.slotMinutes + d.gapMinutes) {
    out.push({ time: fromMin(m), end: fromMin(m + d.slotMinutes) });
  }
  return out;
}

export type Block = { start: string; end: string };
/** A slot is blocked when it overlaps a time the teacher blocked out. */
export const isBlocked = (s: Slot, blocks: Block[]) => blocks.some((b) => toMin(s.time) < toMin(b.end) && toMin(s.end) > toMin(b.start));

const text = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
const ids = (v: unknown, label: string) => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new MeetingInputError(`${label} must be a list`);
  const out = [...new Set(v.map(String))];
  if (out.some((id) => !/^[a-f\d]{24}$/i.test(id))) throw new MeetingInputError(`Check the ${label}`);
  return out;
};

/** https links only (Zoom, Google Meet, Teams...). */
export function readLink(v: unknown) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") throw new Error();
    return u.toString().slice(0, 300);
  } catch {
    throw new MeetingInputError("The meeting link must be a full web address starting with https://");
  }
}

export type MeetingDayFields = DayTimes & {
  title: string;
  description: string;
  date: string;
  format: MeetingFormat;
  location: string;
  onlineLink: string;
  /** Empty: every class at the school */
  classes: string[];
  /** "all": the class and subject teachers of those classes; "chosen": only the teachers listed */
  teacherMode: "all" | "chosen";
  teachers: string[];
  bookingOpensAt: string;
  bookingClosesAt: string;
};

/**
 * Checks a meeting day from the form. today is the school's date (YYYY-MM-DD); the day can't
 * be in the past. Booking must close by the end of the day and open before it closes.
 * at(day, time) turns the day's times into real times at the school (the server knows the time zone).
 */
export function readMeetingDay(body: unknown, o: { today: string; at: (day: string, time: string) => Date; now?: Date }): MeetingDayFields {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const title = text(b.title, 100);
  if (!title) throw new MeetingInputError("Give the meeting day a name, like \"First term PTA meeting\"");
  const date = String(b.date || "");
  if (!isDay(date)) throw new MeetingInputError("Choose the date");
  if (date < o.today) throw new MeetingInputError("The date is in the past");
  const startTime = String(b.startTime || "");
  const endTime = String(b.endTime || "");
  if (!isTime(startTime) || !isTime(endTime)) throw new MeetingInputError("Choose the start and end times");
  if (toMin(endTime) <= toMin(startTime)) throw new MeetingInputError("The end time must be after the start time");
  const slotMinutes = Math.round(Number(b.slotMinutes));
  if (!Number.isFinite(slotMinutes) || slotMinutes < SLOT_MINUTES.min || slotMinutes > SLOT_MINUTES.max) throw new MeetingInputError(`Each meeting is ${SLOT_MINUTES.min} to ${SLOT_MINUTES.max} minutes`);
  const gapMinutes = Math.round(Number(b.gapMinutes ?? 0));
  if (!Number.isFinite(gapMinutes) || gapMinutes < GAP_MINUTES.min || gapMinutes > GAP_MINUTES.max) throw new MeetingInputError(`The gap between meetings is ${GAP_MINUTES.min} to ${GAP_MINUTES.max} minutes`);
  const times = { startTime, endTime, slotMinutes, gapMinutes };
  const slots = daySlots(times);
  if (!slots.length) throw new MeetingInputError("There isn't time for one meeting between the start and end times");
  const fits = Math.floor((toMin(endTime) - toMin(startTime) + gapMinutes) / (slotMinutes + gapMinutes));
  if (fits > MAX_SLOTS) throw new MeetingInputError(`That makes more than ${MAX_SLOTS} meetings per teacher: make the meetings longer or the day shorter`);

  const format = (FORMATS as readonly string[]).includes(String(b.format)) ? (b.format as MeetingFormat) : "in-person";
  const location = text(b.location, 200);
  const onlineLink = readLink(b.onlineLink);
  const teacherMode = b.teacherMode === "chosen" ? "chosen" : "all";
  const teachers = teacherMode === "chosen" ? ids(b.teachers, "teachers") : [];
  if (teacherMode === "chosen" && !teachers.length) throw new MeetingInputError("Choose the teachers taking part");

  const dayStart = o.at(date, startTime);
  const dayEnd = o.at(date, endTime);
  const now = o.now || new Date();
  const opens = b.bookingOpensAt ? new Date(String(b.bookingOpensAt)) : now;
  const closes = b.bookingClosesAt ? new Date(String(b.bookingClosesAt)) : dayStart;
  if (Number.isNaN(opens.getTime()) || Number.isNaN(closes.getTime())) throw new MeetingInputError("Check when booking opens and closes");
  if (closes.getTime() > dayEnd.getTime()) throw new MeetingInputError("Booking must close before the meetings end");
  if (opens.getTime() >= closes.getTime()) throw new MeetingInputError("Booking must open before it closes");

  return {
    title,
    description: String(b.description ?? "").trim().slice(0, 1000),
    date,
    ...times,
    format,
    location,
    onlineLink,
    classes: ids(b.classes, "classes"),
    teacherMode,
    teachers,
    bookingOpensAt: opens.toISOString(),
    bookingClosesAt: closes.toISOString(),
  };
}

export type BookingWindow = { status: DayStatus; bookingOpensAt: string | Date; bookingClosesAt: string | Date };
export type WindowState = "draft" | "cancelled" | "not-open" | "open" | "closed";
export function bookingState(d: BookingWindow, now = new Date()): WindowState {
  if (d.status !== "published") return d.status;
  if (now < new Date(d.bookingOpensAt)) return "not-open";
  if (now >= new Date(d.bookingClosesAt)) return "closed";
  return "open";
}

/** The format of one booking: fixed by the day, or the parent's choice when the day is "both". */
export function bookingFormat(day: MeetingFormat, chosen: unknown): BookingFormat {
  if (day !== "both") return day;
  return chosen === "online" ? "online" : "in-person";
}

// ---- Words ------------------------------------------------------------------------------------

/** "Friday 9 January" (the date is the school's own date). */
export const dayLabel = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
/** "Fri 9 Jan" for short alerts. */
export const shortDay = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
/** "14:30" as "2:30pm". */
export function clock12(t: string) {
  const m = toMin(t);
  const h = Math.floor(m / 60) % 12 || 12;
  return `${h}:${String(m % 60).padStart(2, "0")}${m >= 720 ? "pm" : "am"}`;
}

const firstName = (s: string) => String(s || "").trim().split(/\s+/)[0] || "";

/** Booking is open (or will open): told to each parent of a child in the classes taking part. */
export function bookingOpenText(o: { title: string; date: string; children: string[]; opensAt: string | Date; now?: Date; timeZone?: string }) {
  const kids = o.children.map(firstName).filter(Boolean);
  const who = kids.length === 1 ? `${kids[0]}'s teachers` : kids.length > 1 ? "your children's teachers" : "your child's teachers";
  const future = new Date(o.opensAt) > (o.now || new Date());
  const when = future ? ` Booking opens ${new Date(o.opensAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: o.timeZone || "Africa/Lagos" })}.` : " Tap to book.";
  return { title: o.title.slice(0, 60), body: `Book a meeting with ${who} on ${shortDay(o.date)}.${when}` };
}

export function bookingConfirmedText(o: { teacher: string; child: string; date: string; time: string; changed?: boolean; byStaff?: boolean }) {
  const what = o.changed ? "moved to" : o.byStaff ? "booked by the school for" : "booked for";
  return { title: o.changed ? "Meeting moved" : "Meeting booked", body: `Your meeting with ${o.teacher} about ${firstName(o.child) || "your child"} is ${what} ${shortDay(o.date)} at ${clock12(o.time)}.` };
}

export function bookingCancelledText(o: { teacher: string; child: string; date: string; time: string; byStaff?: boolean }) {
  return {
    title: "Meeting cancelled",
    body: `Your meeting with ${o.teacher} about ${firstName(o.child) || "your child"} on ${shortDay(o.date)} at ${clock12(o.time)} was cancelled${o.byStaff ? " by the school" : ""}. Tap to book another time.`,
  };
}

export function dayCancelledText(o: { title: string; date: string }) {
  return { title: "Meeting day cancelled", body: `${o.title} on ${shortDay(o.date)} has been cancelled. Your bookings for it are cancelled.` };
}

export const meetingsLink = (dayId?: unknown) => (dayId ? `/dashboard/meetings?day=${String(dayId)}` : "/dashboard/meetings");

// ---- Reminders (stage 2) ----------------------------------------------------------------------

/** The day-before reminder goes at this time (school time) the day before the meetings. */
export const DAY_BEFORE_AT = "17:00";
/** The hour-before reminder: this many minutes before each meeting, and not in the last few. */
export const HOUR_BEFORE_MIN = 60;
export const HOUR_BEFORE_LAST_MIN = 5;
/** Leaders can remind families who haven't booked once in this many hours. */
export const NUDGE_GAP_HOURS = 12;

export type ReminderMeeting = { teacher: string; child: string; time: string };

/** The evening before: one alert per parent, naming their meetings (or the first, if many). */
export function dayBeforeText(o: { date: string; meetings: ReminderMeeting[] }) {
  const m = [...o.meetings].sort((a, b) => a.time.localeCompare(b.time));
  const line = (x: ReminderMeeting) => `${clock12(x.time)} with ${x.teacher} about ${firstName(x.child) || "your child"}`;
  const body =
    m.length <= 2
      ? `Tomorrow (${shortDay(o.date)}): ${m.map(line).join("; ")}.`
      : `You have ${m.length} meetings tomorrow (${shortDay(o.date)}). The first is at ${line(m[0])}.`;
  return { title: m.length === 1 ? "Meeting tomorrow" : "Meetings tomorrow", body };
}

export function hourBeforeText(o: { teacher: string; child: string; time: string; online: boolean; place?: string }) {
  const where = o.online ? " Tap for the meeting link." : o.place ? ` At ${o.place}.` : "";
  return { title: `Meeting at ${clock12(o.time)}`, body: `Your meeting with ${o.teacher} about ${firstName(o.child) || "your child"} starts at ${clock12(o.time)}.${where}` };
}

/** The evening before, to each teacher with bookings. */
export function teacherDayBeforeText(o: { date: string; count: number; first: string; last: string }) {
  return {
    title: o.count === 1 ? "Meeting tomorrow" : "Meetings tomorrow",
    body: o.count === 1 ? `You have 1 parent meeting tomorrow (${shortDay(o.date)}) at ${clock12(o.first)}.` : `You have ${o.count} parent meetings tomorrow (${shortDay(o.date)}), from ${clock12(o.first)} to ${clock12(o.last)}.`,
  };
}

/** Sent by a school leader to parents who haven't booked for a child yet. */
export function nudgeText(o: { title: string; children: string[]; closesLabel: string }) {
  const kids = o.children.map(firstName).filter(Boolean);
  const who = kids.length === 1 ? kids[0] : kids.length === 2 ? `${kids[0]} and ${kids[1]}` : kids.length ? "your children" : "your child";
  return { title: `Book your meeting: ${o.title}`.slice(0, 60), body: `You haven't booked a meeting for ${who} yet. Booking closes ${o.closesLabel}.` };
}

// ---- After the meeting (stage 3) --------------------------------------------------------------

export const OUTCOMES = ["attended", "no-show"] as const;
export type MeetingOutcome = (typeof OUTCOMES)[number];
export const OUTCOME_LABELS: Record<MeetingOutcome, string> = { attended: "Attended", "no-show": "Didn't come" };
/** The teacher's notes after a meeting: seen by the parent, school leaders and learning specialists. */
export const NOTES_MAX = 2000;
/** Meetings can be recorded from the time they start until this many days after the day. */
export const RECORD_DAYS = 14;

export type MeetingRecord = { outcome?: MeetingOutcome | ""; notes?: string };

/** What the teacher (or a leader) sends after a meeting: whether the family came, and notes. */
export function readRecord(body: unknown): MeetingRecord {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const out: MeetingRecord = {};
  if (b.outcome !== undefined) {
    if (b.outcome === "" || b.outcome === null) out.outcome = "";
    else if ((OUTCOMES as readonly unknown[]).includes(b.outcome)) out.outcome = b.outcome as MeetingOutcome;
    else throw new MeetingInputError("Say whether the family came");
  }
  if (b.notes !== undefined) {
    if (b.notes !== null && typeof b.notes !== "string") throw new MeetingInputError("Notes must be text");
    const notes = String(b.notes ?? "")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t]+$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (notes.length > NOTES_MAX) throw new MeetingInputError(`Notes can be up to ${NOTES_MAX} characters`);
    out.notes = notes;
  }
  if (out.outcome === undefined && out.notes === undefined) throw new MeetingInputError("Nothing to save");
  return out;
}

/** To the parent, the first time a teacher writes notes. The notes themselves aren't in the alert. */
export function notesText(o: { teacher: string; child: string; date: string }) {
  return { title: "Notes from your meeting", body: `${o.teacher} wrote notes from your meeting about ${firstName(o.child) || "your child"} on ${shortDay(o.date)}. Tap to read them.` };
}
