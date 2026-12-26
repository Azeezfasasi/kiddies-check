import { test } from "node:test";
import assert from "node:assert/strict";

const O = await import("../src/utils/attendanceOutbox.ts");
const R = await import("../src/utils/attendanceRules.ts");

/** A stand-in for localStorage */
function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
    _map: m,
  };
}

const mark = (over = {}) => ({
  id: O.newMarkId(),
  schoolId: "s1",
  classId: "c1",
  studentId: "st1",
  studentName: "Ada Obi",
  date: "2026-12-26",
  status: "present",
  markedVia: "manual",
  markedAt: new Date().toISOString(),
  tries: 0,
  ...over,
});

test("marks are kept per user, and a newer mark for the same child and day replaces the waiting one", () => {
  const st = fakeStorage();
  O.addMark(st, "u1", mark({ status: "present" }));
  O.addMark(st, "u1", mark({ studentId: "st2" }));
  O.addMark(st, "u1", mark({ status: "absent" }));
  O.addMark(st, "u1", mark({ date: "2026-12-25" }));
  O.addMark(st, "u2", mark({ status: "late" }));

  const mine = O.pendingMarks(st, "u1");
  assert.equal(mine.length, 3);
  assert.equal(mine.find((m) => m.studentId === "st1" && m.date === "2026-12-26").status, "absent");
  assert.equal(O.pendingMarks(st, "u2").length, 1, "another teacher's marks are separate");
  assert.deepEqual(O.pendingMarks(st, ""), []);

  assert.deepEqual(O.waitingStatuses(mine, "s1", "2026-12-26"), { st1: "absent", st2: "present" });
  assert.deepEqual(O.waitingStatuses(mine, "s2", "2026-12-26"), {});
});

test("removing sent marks, bumping tries, and clearing the outbox when empty", () => {
  const st = fakeStorage();
  const a = mark();
  const b = mark({ studentId: "st2" });
  O.addMark(st, "u1", a);
  O.addMark(st, "u1", b);
  O.bumpTries(st, "u1", [b.id]);
  assert.equal(O.pendingMarks(st, "u1").find((m) => m.id === b.id).tries, 1);
  O.removeMarks(st, "u1", [a.id]);
  assert.deepEqual(O.pendingMarks(st, "u1").map((m) => m.id), [b.id]);
  O.removeMarks(st, "u1", [b.id]);
  assert.equal(st.getItem("kc_att_outbox:u1"), null);
});

test("a full phone reports the mark wasn't saved", () => {
  const st = fakeStorage();
  st.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  assert.equal(O.addMark(st, "u1", mark()), false);
});

test("broken saved data doesn't crash", () => {
  const st = fakeStorage();
  st.setItem("kc_att_outbox:u1", "{not json");
  assert.deepEqual(O.pendingMarks(st, "u1"), []);
  st.setItem("kc_att_outbox:u1", JSON.stringify({ a: 1 }));
  assert.deepEqual(O.pendingMarks(st, "u1"), []);
});

test("refused marks keep the last 50 and can be cleared", () => {
  const st = fakeStorage();
  O.addRejected(st, "u1", Array.from({ length: 60 }, (_, i) => ({ ...mark({ studentId: `st${i}` }), message: "Not at this school", at: "" })));
  const list = O.rejectedMarks(st, "u1");
  assert.equal(list.length, 50);
  assert.equal(list[49].studentId, "st59");
  O.clearRejected(st, "u1");
  assert.deepEqual(O.rejectedMarks(st, "u1"), []);
});

test("saved lists expire after 14 days and are kept per user", () => {
  const st = fakeStorage();
  O.saveOffline(st, "u1", "classes:s1", [{ _id: "c1" }]);
  assert.deepEqual(O.loadOffline(st, "u1", "classes:s1").data, [{ _id: "c1" }]);
  assert.equal(O.loadOffline(st, "u2", "classes:s1"), null);
  st.setItem("kc_offline:u1:old", JSON.stringify({ at: Date.now() - 15 * 86_400_000, data: [] }));
  assert.equal(O.loadOffline(st, "u1", "old"), null);
  O.pruneOffline(st);
  assert.equal(st.getItem("kc_offline:u1:old"), null);
  assert.ok(st.getItem("kc_offline:u1:classes:s1"));
});

test("only the details the page needs are saved for a student (no parent details)", () => {
  const s = O.slimStudent({ _id: "a", firstName: "Ada", lastName: "Obi", enrollmentNo: "E1", qrCode: "Q", class: { _id: "c1", name: "JSS1", teacher: "t" }, parent: { email: "p@x" } });
  assert.deepEqual(s, { _id: "a", firstName: "Ada", lastName: "Obi", enrollmentNo: "E1", qrCode: "Q", class: { _id: "c1", name: "JSS1" } });
  assert.equal(O.slimStudent({ _id: "b", class: "c1" }).class, null);
});

test("QR cards are matched against saved class lists like the server does", () => {
  const list = [
    { _id: "64aaaaaaaaaaaaaaaaaaaaaa", qrCode: "KC-STU-S1-64AAAAAAAAAAAAAAAAAAAAAA-XYZ" },
    { _id: "64bbbbbbbbbbbbbbbbbbbbbb", qrCode: "" },
  ];
  assert.equal(O.findByQr(list, " kc-stu-s1-64aaaaaaaaaaaaaaaaaaaaaa-xyz\n")._id, list[0]._id);
  assert.equal(O.findByQr(list, "KC-STU-S1-64bbbbbbbbbbbbbbbbbbbbbb-NEW")._id, list[1]._id, "a reissued card still finds the child by id");
  assert.equal(O.findByQr(list, "KC-STU-S1-64cccccccccccccccccccccc-Q"), null);
  assert.equal(O.findByQr(list, "random"), null);
  assert.equal(O.findByQr(list, ""), null);
});

test("every saved class list for a school is searched for the QR scan", () => {
  const st = fakeStorage();
  O.saveOffline(st, "u1", "students:s1:c1", [{ _id: "a" }, { _id: "b" }]);
  O.saveOffline(st, "u1", "students:s1:c2", [{ _id: "b" }, { _id: "c" }]);
  O.saveOffline(st, "u1", "students:s2:c9", [{ _id: "z" }]);
  O.saveOffline(st, "u2", "students:s1:c3", [{ _id: "other-teacher" }]);
  assert.deepEqual(O.savedStudents(st, "u1", "s1").map((s) => s._id).sort(), ["a", "b", "c"]);
});

test("when a mark counts as made: never in the future, refused after 60 days", () => {
  const now = new Date("2026-12-26T10:00:00Z");
  assert.equal(R.cleanMarkedAt("2026-12-26T09:00:00Z", now).toISOString(), "2026-12-26T09:00:00.000Z");
  assert.equal(R.cleanMarkedAt("2027-01-01T00:00:00Z", now), now, "a phone clock ahead is clamped to now");
  assert.equal(R.cleanMarkedAt("2026-10-01T00:00:00Z", now), null);
  assert.equal(R.cleanMarkedAt("nonsense", now), now);
  assert.equal(R.cleanMarkedAt(undefined, now), now);
});

test("the mark's day keeps the date the teacher picked", () => {
  assert.equal(R.attendanceYmd("2026-12-24", R.attendanceDay("2026-12-24")), "2026-12-24");
  const d = new Date(2026, 11, 3);
  assert.equal(R.attendanceYmd(d.toISOString(), d), "2026-12-03");
  assert.deepEqual([...R.ATTENDANCE_STATUSES].sort(), ["absent", "late", "present"]);
});
