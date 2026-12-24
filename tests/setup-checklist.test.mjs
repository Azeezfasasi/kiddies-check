import { test } from "node:test";
import assert from "node:assert/strict";
import { SETUP_ITEMS, evaluateChecklist, summarizeChecklist } from "../src/utils/setupChecklist.ts";

const TERM = { session: "2026/2027", term: "first", label: "First term 2026/2027" };
const saved = { how: "saved", at: "2026-12-01T00:00:00.000Z", by: "Ada Leader" };

const EMPTY = {
  classes: 0, classesWithTeacher: 0, classesWithSubjects: 0, classesWithFees: 0,
  students: 0, studentsInClass: 0, studentsWithParent: 0,
  subjectsTaught: 0, subjectsWithTeacher: 0,
  teachers: 0, teachersAccepted: 0, parents: 0, parentsAccepted: 0,
  reportCardSettings: null, staffSignInSettings: null,
  attendanceThisTerm: false, assessmentThisTerm: false, term: TERM,
};
const FULL = {
  classes: 22, classesWithTeacher: 22, classesWithSubjects: 22, classesWithFees: 22,
  students: 169, studentsInClass: 169, studentsWithParent: 169,
  subjectsTaught: 14, subjectsWithTeacher: 14,
  teachers: 18, teachersAccepted: 18, parents: 120, parentsAccepted: 120,
  reportCardSettings: saved, staffSignInSettings: { ...saved, how: "reviewed" },
  attendanceThisTerm: true, assessmentThisTerm: true, term: TERM,
};
const run = (facts, levels = {}, role = "school-leader", opts) => evaluateChecklist(facts, levels, role, opts);
const get = (items, key) => items.find((i) => i.key === key);

test("the config has the 14 items, each with a title, reason, group, fix link and check", () => {
  assert.equal(SETUP_ITEMS.length, 14);
  assert.deepEqual(SETUP_ITEMS.map((i) => i.group).filter((g) => g === "essential").length, 7);
  for (const i of SETUP_ITEMS) {
    assert.ok(i.key && i.title && i.why && i.fix.href.startsWith("/dashboard/") && typeof i.evaluate === "function" && i.needs.length && i.fixRoles.length, i.key);
  }
  assert.equal(new Set(SETUP_ITEMS.map((i) => i.key)).size, 14);
});

test("brand-new empty school: nothing is Done, nothing says 'all classes have teachers'", () => {
  const items = run(EMPTY);
  assert.ok(items.every((i) => i.status === "not-started"), items.filter((i) => i.status !== "not-started").map((i) => i.key).join());
  const t = get(items, "class-teachers");
  assert.equal(t.progress, "No classes yet.");
  assert.doesNotMatch(t.progress, /all/i);
  const s = summarizeChecklist(items);
  assert.deepEqual(s.essential, { done: 0, applicable: 7 });
  assert.deepEqual(s.overall, { done: 0, applicable: 14 });
  assert.equal(s.setupComplete, false);
});

test("fully set-up school: every item Done, setup complete, no fix buttons", () => {
  const items = run(FULL);
  assert.ok(items.every((i) => i.status === "done"), items.filter((i) => i.status !== "done").map((i) => i.key).join());
  assert.ok(items.every((i) => !i.canFix));
  const s = summarizeChecklist(items);
  assert.deepEqual(s.essential, { done: 7, applicable: 7 });
  assert.deepEqual(s.overall, { done: 14, applicable: 14 });
  assert.equal(s.setupComplete, true);
  assert.deepEqual(s.next, []);
  assert.equal(get(items, "class-teachers").progress, "All 22 classes have a class teacher.");
  assert.equal(get(items, "report-card-settings").progress, "Saved by Ada Leader on 1 Dec 2026.");
  assert.match(get(items, "staff-sign-in").progress, /^Marked as reviewed by Ada Leader/);
});

test("9 of 22 classes have a class teacher: exact progress and what's left", () => {
  const t = get(run({ ...FULL, classesWithTeacher: 9 }), "class-teachers");
  assert.equal(t.status, "in-progress");
  assert.equal(t.progress, "9 of 22 classes have a class teacher. 13 left.");
  assert.equal(t.todo, "13 classes still need a teacher");
  assert.equal(t.canFix, true);
  assert.equal(get(run({ ...FULL, classesWithTeacher: 0 }), "class-teachers").status, "not-started");
  assert.equal(get(run({ ...FULL, classesWithTeacher: 21 }), "class-teachers").todo, "1 class still needs a teacher");
});

test("a finished item reopens as soon as the live count drops", () => {
  assert.equal(get(run(FULL), "students-in-class").status, "done");
  const reopened = run({ ...FULL, students: 170 }); // a new student without a class
  assert.equal(get(reopened, "students-in-class").status, "in-progress");
  assert.equal(get(reopened, "students-in-class").todo, "1 student still needs a class");
  const s = summarizeChecklist(reopened);
  assert.equal(s.setupComplete, false);
  assert.equal(s.next[0], "students-in-class");
});

test("feature Off: its items are Not applicable and left out of progress", () => {
  const items = run({ ...FULL, classesWithTeacher: 9 }, { "class-assignment": "off" });
  for (const key of ["class-teachers", "subject-teachers"]) {
    assert.equal(get(items, key).status, "not-applicable");
    assert.equal(get(items, key).canFix, false);
  }
  const s = summarizeChecklist(items);
  assert.deepEqual(s.essential, { done: 5, applicable: 5 });
  assert.equal(s.setupComplete, true);
});

test("feature View only: status shown, no fix button", () => {
  const items = run({ ...FULL, classesWithTeacher: 9 }, { "class-assignment": "read-only" });
  const t = get(items, "class-teachers");
  assert.equal(t.status, "in-progress");
  assert.equal(t.featureLevel, "read-only");
  assert.equal(t.canFix, false);
  const r = get(run({ ...FULL, reportCardSettings: null }, { "report-cards": "read-only" }), "report-card-settings");
  assert.equal(r.status, "not-started");
  assert.equal(r.canReview, false);
});

test("one failed check: only that item says Couldn't check, never Done, and progress leaves it out", () => {
  const facts = { ...FULL };
  delete facts.classesWithTeacher;
  const items = run(facts);
  const t = get(items, "class-teachers");
  assert.equal(t.status, "unknown");
  assert.equal(t.canFix, false);
  assert.ok(items.filter((i) => i.key !== "class-teachers").every((i) => i.status === "done"));
  const s = summarizeChecklist(items);
  assert.equal(s.unchecked, 1);
  assert.deepEqual(s.essential, { done: 6, applicable: 6 });
  assert.equal(s.setupComplete, false, "can't call setup complete while an Essential item couldn't be checked");
});

test("a check that throws is Couldn't check, not a crash", () => {
  const items = run({ ...FULL, term: { get label() { throw new Error("boom"); } } });
  assert.equal(get(items, "fees").status, "unknown");
});

test("no current term: fees, first attendance and first assessment are Not applicable", () => {
  const items = run({ ...EMPTY, term: null });
  for (const key of ["fees", "first-attendance", "first-assessment"]) {
    assert.equal(get(items, key).status, "not-applicable", key);
    assert.match(get(items, key).progress, /current term/);
  }
});

test("settings items: Mark as reviewed only when nothing is saved and the user may fix it", () => {
  const items = run({ ...FULL, reportCardSettings: null, staffSignInSettings: null });
  assert.equal(get(items, "report-card-settings").canReview, true);
  assert.equal(get(items, "staff-sign-in").canReview, true);
  // Staff sign-in rules are for leaders and admins, not learning specialists
  const ls = run({ ...FULL, reportCardSettings: null, staffSignInSettings: null }, {}, "learning-specialist");
  assert.equal(get(ls, "report-card-settings").canReview, true);
  assert.equal(get(ls, "staff-sign-in").canReview, false);
  assert.equal(get(ls, "staff-sign-in").canFix, false);
  assert.equal(get(run(FULL), "report-card-settings").canReview, false);
});

test("view-only viewers (platform roles) get no buttons", () => {
  const items = run({ ...EMPTY }, {}, "school-director", { canEdit: false });
  assert.ok(items.every((i) => !i.canFix && !i.canReview));
});

test("top 3 unfinished: Essential first, in checklist order", () => {
  const s = summarizeChecklist(run({ ...FULL, studentsWithParent: 100, classesWithSubjects: 20, teachersAccepted: 10, attendanceThisTerm: false }));
  assert.deepEqual(s.next, ["class-subjects", "teacher-invites", "student-parents"]);
});
