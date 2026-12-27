import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// Let Node's TypeScript support follow "./x" imports to "./x.ts" (the app's bundler does this itself)
register(
  "data:text/javascript," +
    encodeURIComponent(
      "export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (/^\\.\\.?\\//.test(s) && !/\\.[cm]?[jt]s$/.test(s)) return n(s + '.ts', c); throw e; } }"
    ),
  import.meta.url
);

const M = await import("../src/utils/meetings.ts");
const E = await import("../src/app/server/templates/meetingEmailTemplates.ts");
const P = await import("../src/utils/push.ts");
const F = await import("../src/utils/schoolFeatures.ts");

const NOW = new Date("2026-12-27T09:00:00Z");
// Lagos is UTC+1 all year
const at = (day, time) => new Date(`${day}T${time}:00+01:00`);
const base = { title: "PTA meeting", date: "2027-01-09", startTime: "09:00", endTime: "10:00", slotMinutes: 10, gapMinutes: 0 };
const read = (b) => M.readMeetingDay({ ...base, ...b }, { today: "2026-12-27", at, now: NOW });

test("slots run from the start, each meeting then the gap, until one would end too late", () => {
  assert.deepEqual(M.daySlots({ startTime: "09:00", endTime: "10:00", slotMinutes: 15, gapMinutes: 0 }).map((s) => s.time), ["09:00", "09:15", "09:30", "09:45"]);
  const g = M.daySlots({ startTime: "09:00", endTime: "10:00", slotMinutes: 10, gapMinutes: 5 });
  assert.deepEqual(g.map((s) => `${s.time}-${s.end}`), ["09:00-09:10", "09:15-09:25", "09:30-09:40", "09:45-09:55"]);
  assert.equal(M.daySlots({ startTime: "09:00", endTime: "09:05", slotMinutes: 10, gapMinutes: 0 }).length, 0);
});

test("a blocked-out time covers every slot it overlaps, and nothing it only touches", () => {
  const slots = M.daySlots({ startTime: "09:00", endTime: "10:00", slotMinutes: 15, gapMinutes: 0 });
  const blocked = slots.filter((s) => M.isBlocked(s, [{ start: "09:20", end: "09:45" }])).map((s) => s.time);
  assert.deepEqual(blocked, ["09:15", "09:30"]);
});

test("a meeting day needs a name, a date that isn't past, and times that fit a meeting", () => {
  assert.throws(() => read({ title: " " }), /Give the meeting day a name/);
  assert.throws(() => read({ date: "2026-12-20" }), /in the past/);
  assert.throws(() => read({ date: "2027-02-30" }), /Choose the date/);
  assert.throws(() => read({ date: "2027-13-01" }), /Choose the date/);
  assert.throws(() => read({ endTime: "08:00" }), /end time must be after/);
  assert.throws(() => read({ slotMinutes: 3 }), /5 to 60 minutes/);
  assert.throws(() => read({ gapMinutes: 45 }), /0 to 30 minutes/);
  assert.throws(() => read({ endTime: "09:04", slotMinutes: 5 }), /isn't time for one meeting/);
  assert.throws(() => read({ startTime: "00:00", endTime: "23:55", slotMinutes: 5 }), /more than 96 meetings/);
  assert.throws(() => read({ teacherMode: "chosen" }), /Choose the teachers/);
  assert.throws(() => read({ classes: ["nope"] }), /Check the classes/);
  assert.throws(() => read({ onlineLink: "http://zoom.us/j/1" }), /starting with https/);
});

test("booking opens now and closes when the meetings start, unless set; it must close by the end", () => {
  const d = read({});
  assert.equal(d.bookingOpensAt, NOW.toISOString());
  assert.equal(d.bookingClosesAt, "2027-01-09T08:00:00.000Z");
  assert.throws(() => read({ bookingClosesAt: "2027-01-09T09:30:00Z" }), /close before the meetings end/);
  assert.throws(() => read({ bookingOpensAt: "2027-01-08T10:00:00Z", bookingClosesAt: "2027-01-08T09:00:00Z" }), /open before it closes/);
  assert.equal(read({ format: "zoom" }).format, "in-person");
  assert.deepEqual(read({ teacherMode: "chosen", teachers: ["6b0a5cdded6f4dac1423cb6a", "6b0a5cdded6f4dac1423cb6a"] }).teachers, ["6b0a5cdded6f4dac1423cb6a"]);
});

test("the booking window: drafts and cancelled days aren't bookable; open between the two times", () => {
  const w = { status: "published", bookingOpensAt: "2027-01-01T08:00:00Z", bookingClosesAt: "2027-01-09T08:00:00Z" };
  assert.equal(M.bookingState({ ...w, status: "draft" }, NOW), "draft");
  assert.equal(M.bookingState({ ...w, status: "cancelled" }, NOW), "cancelled");
  assert.equal(M.bookingState(w, NOW), "not-open");
  assert.equal(M.bookingState(w, new Date("2027-01-05T08:00:00Z")), "open");
  assert.equal(M.bookingState(w, new Date("2027-01-09T08:00:00Z")), "closed");
});

test("a day that is in person or online fixes the format; 'both' lets the parent choose", () => {
  assert.equal(M.bookingFormat("in-person", "online"), "in-person");
  assert.equal(M.bookingFormat("online", "in-person"), "online");
  assert.equal(M.bookingFormat("both", "online"), "online");
  assert.equal(M.bookingFormat("both", "anything"), "in-person");
});

test("alerts use first names and short dates, and say who made the change", () => {
  assert.equal(M.clock12("09:05"), "9:05am");
  assert.equal(M.clock12("12:30"), "12:30pm");
  assert.equal(M.clock12("00:15"), "12:15am");
  const open = M.bookingOpenText({ title: "PTA meeting", date: "2027-01-09", children: ["Ada Adeyemi"], opensAt: NOW, now: NOW });
  assert.equal(open.body, "Book a meeting with Ada's teachers on Sat 9 Jan. Tap to book.");
  const later = M.bookingOpenText({ title: "PTA", date: "2027-01-09", children: ["Ada", "Tunde"], opensAt: "2027-01-02T09:00:00Z", now: NOW });
  assert.match(later.body, /your children's teachers.*Booking opens Sat 2 Jan\./);
  assert.equal(M.bookingConfirmedText({ teacher: "Mrs Bello", child: "Ada Adeyemi", date: "2027-01-09", time: "09:30" }).body, "Your meeting with Mrs Bello about Ada is booked for Sat 9 Jan at 9:30am.");
  assert.match(M.bookingConfirmedText({ teacher: "Mrs Bello", child: "Ada", date: "2027-01-09", time: "09:30", byStaff: true }).body, /booked by the school for/);
  assert.equal(M.bookingConfirmedText({ teacher: "T", child: "Ada", date: "2027-01-09", time: "09:30", changed: true }).title, "Meeting moved");
  assert.match(M.bookingCancelledText({ teacher: "T", child: "Ada", date: "2027-01-09", time: "09:30", byStaff: true }).body, /cancelled by the school/);
  assert.equal(M.meetingsLink("abc"), "/dashboard/meetings?day=abc");
});

test("emails escape what people typed, and give a plain-text version", () => {
  const e = E.bookingEmail({
    schoolName: "More <Home> School",
    parentName: "Mrs O'Neil",
    title: "PTA & open day",
    dateLabel: "Saturday 9 January",
    slot: "9:30am to 9:40am",
    teacher: "Mr <b>Bello</b>",
    child: "Ada Adeyemi",
    where: "Online: https://meet.example.com/x",
    note: "<script>alert(1)</script>",
    url: "https://kiddiescheck.com/dashboard/meetings?day=1",
    change: "booked-by-school",
  });
  assert.ok(!e.html.includes("<script>") && !e.html.includes("<b>Bello"));
  assert.ok(e.html.includes("More &lt;Home&gt; School") && e.html.includes("Mrs O&#39;Neil"));
  assert.match(e.text, /The school has booked a meeting for you with Mr <b>Bello<\/b> about Ada Adeyemi/);
  assert.match(e.subject, /^Meeting booked: .*9:30am$/);
  const day = E.dayCancelledEmail({ schoolName: "S", title: "PTA", dateLabel: "Saturday 9 January", meetings: ["9:00am: Mr A about Ada", "9:30am: Mrs B about Tunde"], url: "https://x" });
  assert.match(day.text, /Your meetings: 9:00am: Mr A about Ada\n9:30am: Mrs B about Tunde/);
  const open = E.meetingDayEmail({ schoolName: "S", title: "PTA", dateLabel: "Saturday 9 January", hours: "9:00am to 1:00pm", where: "In person", children: ["Ada"], opensLabel: null, closesLabel: "Sat 9 Jan, 9:00 am", url: "https://x" });
  assert.match(open.subject, /^Book your meeting/);
  assert.equal(E.cancelledEmail({ schoolName: "S", title: "PTA", dateLabel: "Sat", slot: "9:00am to 9:10am", teacher: "T", child: "Ada", url: "https://x" }).subject, "Meeting cancelled: T, Sat");
});

test("meetings has its own school switch (on by default) and parent phone alert", () => {
  assert.ok(F.SCHOOL_FEATURES.some((f) => f.key === "meetings"));
  assert.equal(F.featureForPath("/dashboard/meetings"), "meetings");
  const alert = P.PUSH_ALERTS.find((a) => a.key === "meetings");
  assert.deepEqual(alert.roles, ["parent"]);
});
