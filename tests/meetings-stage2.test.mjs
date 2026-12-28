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
const C = await import("../src/utils/meetingCalendar.ts");
const SC = await import("../src/utils/meetingSchedule.ts");
const E = await import("../src/app/server/templates/meetingEmailTemplates.ts");
const P = await import("../src/utils/push.ts");

test("the evening-before alert names one or two meetings, or counts more and gives the first", () => {
  const one = M.dayBeforeText({ date: "2027-01-15", meetings: [{ teacher: "Mrs Bello", child: "Ada Adeyemi", time: "09:20" }] });
  assert.deepEqual(one, { title: "Meeting tomorrow", body: "Tomorrow (Fri 15 Jan): 9:20am with Mrs Bello about Ada." });
  const two = M.dayBeforeText({ date: "2027-01-15", meetings: [{ teacher: "Mr Ojo", child: "Tunde", time: "10:00" }, { teacher: "Mrs Bello", child: "Ada", time: "09:20" }] });
  assert.equal(two.body, "Tomorrow (Fri 15 Jan): 9:20am with Mrs Bello about Ada; 10:00am with Mr Ojo about Tunde.");
  const three = M.dayBeforeText({ date: "2027-01-15", meetings: [{ teacher: "A", child: "Ada", time: "11:00" }, { teacher: "B", child: "Ada", time: "09:00" }, { teacher: "C", child: "Ada", time: "10:00" }] });
  assert.equal(three.body, "You have 3 meetings tomorrow (Fri 15 Jan). The first is at 9:00am with B about Ada.");
});

test("the hour-before alert says where; teachers get a count; the nudge names the children", () => {
  assert.equal(M.hourBeforeText({ teacher: "Mrs Bello", child: "Ada A", time: "14:30", online: true }).body, "Your meeting with Mrs Bello about Ada starts at 2:30pm. Tap for the meeting link.");
  assert.equal(M.hourBeforeText({ teacher: "T", child: "Ada", time: "09:00", online: false, place: "School hall" }).body, "Your meeting with T about Ada starts at 9:00am. At School hall.");
  assert.equal(M.hourBeforeText({ teacher: "T", child: "Ada", time: "09:00", online: false }).title, "Meeting at 9:00am");
  assert.equal(M.teacherDayBeforeText({ date: "2027-01-15", count: 6, first: "09:00", last: "09:50" }).body, "You have 6 parent meetings tomorrow (Fri 15 Jan), from 9:00am to 9:50am.");
  assert.equal(M.teacherDayBeforeText({ date: "2027-01-15", count: 1, first: "09:00", last: "09:00" }).body, "You have 1 parent meeting tomorrow (Fri 15 Jan) at 9:00am.");
  assert.equal(M.nudgeText({ title: "PTA", children: ["Ada Adeyemi", "Tunde Adeyemi"], closesLabel: "Thu 14 Jan, 5:00pm" }).body, "You haven't booked a meeting for Ada and Tunde yet. Booking closes Thu 14 Jan, 5:00pm.");
});

test("calendar files: UTC times, escaped text, folded long lines, CRLF, an alarm an hour before", () => {
  const ev = C.parentEvent({
    id: "b1",
    startsAt: "2027-01-15T08:20:00.000Z",
    endsAt: "2027-01-15T08:30:00.000Z",
    dayTitle: "PTA meeting, first term; all classes",
    teacher: "Mrs Bello",
    child: "Ada Adeyemi",
    where: "Online: https://meet.example.com/abc",
    note: "Reading, and maths",
    url: "https://kiddiescheck.com/dashboard/meetings?day=1",
  });
  assert.equal(ev.title, "Meeting with Mrs Bello about Ada");
  assert.equal(ev.location, "https://meet.example.com/abc");
  const ics = C.meetingIcs([ev], new Date("2026-12-27T10:00:00Z"));
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!/[^\r]\n/.test(ics), "every line ends in CRLF");
  assert.match(ics, /DTSTART:20270115T082000Z\r\nDTEND:20270115T083000Z/);
  assert.match(ics, /UID:meeting-b1@kiddiescheck/);
  assert.match(ics, /TRIGGER:-PT1H/);
  assert.ok(ics.split("\r\n").every((l) => l.length <= 75), "no line longer than 75");
  const unfolded = ics.replace(/\r\n /g, "");
  assert.match(unfolded, /DESCRIPTION:PTA meeting\\, first term\\; all classes\\nOnline: https:\/\/meet.example.com\/abc\\nYour note: Reading\\, and maths/);
  const inPerson = C.parentEvent({ id: "b2", startsAt: "2027-01-15T08:00:00Z", endsAt: "2027-01-15T08:10:00Z", dayTitle: "PTA", teacher: "T", child: "Ada", where: "In person at School hall" });
  assert.equal(inPerson.location, "School hall");
  const te = C.teacherEvent({ id: "b3", startsAt: "2027-01-15T08:00:00Z", endsAt: "2027-01-15T08:10:00Z", dayTitle: "PTA", child: "Ada Adeyemi", className: "JSS 1", parent: "Mrs Adeyemi", where: "In person at the school", online: false });
  assert.equal(te.title, "Parent meeting: Ada Adeyemi (JSS 1)");
  assert.equal(C.icsFileName("First term PTA!", "2027-01-15"), "First-term-PTA-2027-01-15.ics");
});

test("the printed schedule: every time for a teacher's own list, meetings only for the front desk", () => {
  const t = {
    name: "Mrs Bello",
    roles: ["Class teacher"],
    rows: [
      { time: "09:00", end: "09:10", status: "booked", pupil: "Ada Adeyemi", className: "JSS 1", parent: "Mrs Adeyemi", online: true, note: "Reading" },
      { time: "09:10", end: "09:20", status: "free" },
      { time: "09:20", end: "09:30", status: "blocked" },
    ],
  };
  const all = SC.scheduleLines(t, true);
  assert.deepEqual(all.map((l) => l.text), ["Ada Adeyemi · JSS 1 · with Mrs Adeyemi · online", "Free", "Not free"]);
  assert.equal(all[0].time, "9:00am to 9:10am");
  assert.equal(all[0].note, "Note: Reading");
  assert.equal(SC.scheduleLines(t, false).length, 1);
  assert.equal(SC.scheduleLines({ ...t, rows: [] }, false)[0].text, "No meetings booked");
  assert.equal(SC.scheduleLines({ ...t, away: true }, true)[0].text, "Not taking part");
  const sum = SC.scheduleSummary({ school: "S", title: "PTA", dateLabel: "Friday 15 January", hours: "9:00am to 10:00am", where: "In person", printedAt: new Date("2026-12-27T10:00:00Z"), teachers: [t, t], showFree: false });
  assert.equal(sum.count, "2 meetings booked with 2 teachers");
  assert.equal(SC.scheduleFileName("PTA meeting", "2027-01-15", "Mrs Bello"), "PTA-meeting-Mrs-Bello-2027-01-15.pdf");
});

test("reminder and nudge emails", () => {
  const r = E.reminderEmail({ schoolName: "S", parentName: "Mrs A", title: "PTA", dateLabel: "Friday 15 January", meetings: ["9:20am: Mrs Bello about Ada"], where: "In person at Hall", url: "https://x" });
  assert.equal(r.subject, "Reminder: PTA tomorrow, Friday 15 January");
  assert.match(r.text, /Your meeting: 9:20am: Mrs Bello about Ada/);
  const n = E.nudgeEmail({ schoolName: "S", title: "PTA", dateLabel: "Friday 15 January", hours: "9:00am to 1:00pm", children: ["Ada Adeyemi"], closesLabel: "Thu 14 Jan, 5:00pm", url: "https://x" });
  assert.match(n.text, /You haven't booked a meeting for Ada Adeyemi at PTA yet/);
});

test("teachers can choose the meetings phone alert (for the evening-before summary)", () => {
  assert.deepEqual(P.PUSH_ALERTS.find((a) => a.key === "meetings").roles, ["parent", "teacher"]);
});
