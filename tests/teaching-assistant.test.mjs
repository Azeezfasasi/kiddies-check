// Teaching assistant: performance figures, levels and access rules.
// Run with: npm test   (Node's built-in test runner; Node 22.18+ reads the .ts files directly)
import { test } from "node:test";
import assert from "node:assert/strict";
import { PERFORMANCE_LEVELS, PERFORMANCE_DATA } from "../src/app/server/ai/teaching/config.ts";
import {
  toPercent,
  levelFor,
  summarizeClass,
  dataNotes,
  summarizeTopics,
  questionMarks,
  NameRegistry,
} from "../src/app/server/ai/teaching/performanceMath.ts";
import { allowedOptions, resolveRef, classNamedIn, subjectNamedIn } from "../src/app/server/ai/teaching/accessRules.ts";

const T = PERFORMANCE_LEVELS;
const summarize = (studentIds, records, extra = {}) =>
  summarizeClass({ studentIds, records, thresholds: T, trendAssessments: PERFORMANCE_DATA.trendAssessments, steadyWithin: PERFORMANCE_DATA.steadyWithin, ...extra });
const rec = (student, score, maxScore = 100, date = "2026-11-10", type = "test") => ({ student, score, maxScore, date, type });

// ---------- levels ----------

test("boundary scores: 49 needs support, 50 on track, 74 on track, 75 advanced", () => {
  assert.equal(levelFor(49, T), "needs-support");
  assert.equal(levelFor(49.9, T), "needs-support");
  assert.equal(levelFor(50, T), "on-track");
  assert.equal(levelFor(74, T), "on-track");
  assert.equal(levelFor(74.9, T), "on-track");
  assert.equal(levelFor(75, T), "advanced");
});

test("boundary scores group students correctly in a class summary", () => {
  const s = summarize(["a", "b", "c", "d"], [rec("a", 49), rec("b", 50), rec("c", 74), rec("d", 75)]);
  assert.deepEqual(s.groups.needsSupport, ["a"]);
  assert.deepEqual(s.groups.onTrack, ["b", "c"]);
  assert.deepEqual(s.groups.advanced, ["d"]);
});

// ---------- different maximum scores ----------

test("scores are converted to percentages of their own maximum before comparing", () => {
  assert.equal(toPercent(15, 20), 75);
  assert.equal(toPercent(37, 50), 74);
  assert.equal(toPercent(9.8, 20), 49);
  const s = summarize(["a", "b", "c"], [rec("a", 15, 20), rec("b", 37, 50), rec("c", 9.8, 20)]);
  assert.deepEqual(s.groups.advanced, ["a"]); // 15/20 = 75%, not "15"
  assert.deepEqual(s.groups.onTrack, ["b"]); // 37/50 = 74%
  assert.deepEqual(s.groups.needsSupport, ["c"]); // 9.8/20 = 49%
});

test("a student's average mixes maximums correctly (8/10 and 30/60 = 80% and 50% -> 65%)", () => {
  const s = summarize(["a"], [rec("a", 8, 10, "2026-11-01"), rec("a", 30, 60, "2026-11-08")]);
  assert.equal(s.students[0].average, 65);
  assert.equal(s.students[0].level, "on-track");
});

test("unusable scores (maximum 0, negative or missing) are ignored, not treated as 0%", () => {
  assert.equal(toPercent(5, 0), null);
  assert.equal(toPercent(-1, 10), null);
  assert.equal(toPercent(null, 10), null);
  const s = summarize(["a", "b"], [rec("a", 5, 0), rec("b", 80)]);
  assert.deepEqual(s.missingScores, ["a"]);
  assert.equal(s.classAverage, 80);
});

// ---------- missing scores ----------

test("students with no scores are listed separately and never counted as zero", () => {
  const s = summarize(["a", "b", "c", "d"], [rec("a", 60), rec("b", 80), rec("c", 70)]);
  assert.deepEqual(s.missingScores, ["d"]);
  assert.equal(s.studentsAssessed, 3);
  assert.equal(s.classAverage, 70); // (60 + 80 + 70) / 3, not / 4
  assert.ok(!s.groups.needsSupport.includes("d"));
});

test("scores for students no longer in the class are left out", () => {
  const s = summarize(["a"], [rec("a", 60), rec("left-school", 10)]);
  assert.equal(s.studentsAssessed, 1);
  assert.equal(s.classAverage, 60);
});

// ---------- no assessments ----------

test("no assessments: no average, no groups, everyone listed as having no scores", () => {
  const s = summarize(["a", "b"], []);
  assert.equal(s.assessmentCount, 0);
  assert.equal(s.classAverage, null);
  assert.equal(s.spread, null);
  assert.equal(s.trend.direction, "not enough data");
  assert.deepEqual(s.groups, { needsSupport: [], onTrack: [], advanced: [] });
  assert.deepEqual(s.missingScores, ["a", "b"]);
  const notes = dataNotes(s, { ...PERFORMANCE_DATA, now: new Date("2026-11-20"), topicAsked: false, topicDataFound: false });
  assert.equal(notes.length, 1);
  assert.match(notes[0], /No assessments/);
});

// ---------- trend, spread and data cautions ----------

test("trend compares the first and last of the recent assessments", () => {
  const up = summarize(["a", "b"], [rec("a", 40, 100, "2026-10-01"), rec("b", 50, 100, "2026-10-01"), rec("a", 60, 100, "2026-11-01"), rec("b", 70, 100, "2026-11-01")]);
  assert.equal(up.trend.direction, "improving");
  assert.equal(up.trend.change, 20);
  const flat = summarize(["a"], [rec("a", 60, 100, "2026-10-01"), rec("a", 62, 100, "2026-11-01")]);
  assert.equal(flat.trend.direction, "steady");
  const down = summarize(["a"], [rec("a", 80, 100, "2026-10-01"), rec("a", 60, 100, "2026-11-01")]);
  assert.equal(down.trend.direction, "declining");
  assert.equal(down.assessments.length, 2);
  assert.equal(down.newestDate, "2026-11-01");
});

test("an assessment is one type on one day; spread is across student averages", () => {
  const s = summarize(["a", "b"], [rec("a", 40, 100, "2026-11-01", "test"), rec("b", 80, 100, "2026-11-01", "test"), rec("a", 50, 100, "2026-11-01", "classwork")]);
  assert.equal(s.assessmentCount, 2);
  assert.deepEqual(s.spread, { lowest: 45, highest: 80, standardDeviation: 17.5 });
});

test("few students, partial coverage and old data are flagged", () => {
  const s = summarize(["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"], [rec("a", 60, 100, "2026-08-01"), rec("b", 70, 100, "2026-08-01")]);
  const notes = dataNotes(s, { ...PERFORMANCE_DATA, now: new Date("2026-11-20"), topicAsked: false, topicDataFound: false }).join(" ");
  assert.match(notes, /Only 2 student/);
  assert.match(notes, /2 of 10 students/);
  assert.match(notes, /days old/);
  assert.match(notes, /no trend/);
});

// ---------- subject-only data and topic results ----------

test("subject-only data: asking about a topic with no tagged questions says so and claims nothing", () => {
  const s = summarize(["a"], [rec("a", 60)]);
  const topics = summarizeTopics(["fractions"], [], [], T);
  assert.equal(topics[0].questions, 0);
  assert.equal(topics[0].studentsAnswered, 0);
  assert.equal(topics[0].average, null);
  const notes = dataNotes(s, { ...PERFORMANCE_DATA, now: new Date("2026-11-20"), topicAsked: true, topicDataFound: false }).join(" ");
  assert.match(notes, /per subject, not per topic/);
});

test("topic results come from tagged CBT questions, with pending theory marks left out", () => {
  const questions = [
    { id: "q1", topics: ["Fractions"], marks: 2, type: "objective", correctOptionId: "o1" },
    { id: "q2", topics: ["Adding fractions"], marks: 2, type: "objective", correctOptionId: "o2" },
    { id: "q3", topics: ["Fractions"], marks: 4, type: "theory" },
    { id: "q4", topics: ["Decimals"], marks: 2, type: "objective", correctOptionId: "o9" },
  ];
  const attempts = [
    // a: q1 right, q2 wrong, theory marked 4/4 -> 6/8 = 75%
    { student: "a", answers: [{ question: "q1", selectedOptionId: "o1" }, { question: "q2", selectedOptionId: "x" }, { question: "q3", text: "answer", marksAwarded: 4 }] },
    // b: q1 wrong, q2 right, theory not marked yet (left out) -> 2/4 = 50%
    { student: "b", answers: [{ question: "q1", selectedOptionId: "x" }, { question: "q2", selectedOptionId: "o2" }, { question: "q3", text: "answer", marksAwarded: null }] },
    // c: nothing answered, blank theory -> 0/8 = 0%
    { student: "c", answers: [] },
  ];
  const [fractions] = summarizeTopics(["fractions"], questions, attempts, T);
  assert.equal(fractions.questions, 3);
  assert.deepEqual(fractions.matchedTags.sort(), ["Adding fractions", "Fractions"]);
  assert.equal(fractions.studentsAnswered, 3);
  assert.deepEqual(fractions.groups.advanced, ["a"]);
  assert.deepEqual(fractions.groups.onTrack, ["b"]);
  assert.deepEqual(fractions.groups.needsSupport, ["c"]);
  assert.equal(questionMarks(questions[2], { question: "q3", text: "x", marksAwarded: null }), null);
  assert.equal(questionMarks(questions[2], { question: "q3", text: "  " }), 0);
});

// ---------- names never sent to the AI ----------

test("student labels are restored to names, and names hidden again for follow-ups", () => {
  const names = new NameRegistry();
  for (let i = 1; i <= 12; i++) names.label(`id${i}`, `Pupil${i} Okafor`);
  assert.equal(names.label("id1", "Pupil1 Okafor"), "Student 1"); // same student, same label
  assert.equal(names.restore("Student 12 and Student 1"), "Pupil12 Okafor and Pupil1 Okafor");
  assert.equal(names.hide("pupil12 okafor did well"), "Student 12 did well");
});

// ---------- access ----------

const S1 = "school-1";
const S2 = "school-2";
const classes = [
  { id: "5A", name: "Basic 5 A", school: S1, classTeacher: "teacherA", subjects: ["maths1", "english1"] },
  { id: "5B", name: "Basic 5 B", school: S1, classTeacher: "teacherB", subjects: ["maths1", "english1"] },
  { id: "4A", name: "Basic 4 A", school: S1, classTeacher: "teacherB", subjects: ["science1"] },
  { id: "X1", name: "Basic 5 A", school: S2, classTeacher: "teacherZ", subjects: ["maths2"] },
];
const subjects = [
  { id: "maths1", name: "Mathematics", school: S1, teacher: "teacherA", classes: ["5A", "5B"] },
  { id: "english1", name: "English", school: S1, teacher: "teacherB", classes: ["5A", "5B"] },
  { id: "science1", name: "Basic Science", school: S1, teacher: "teacherB", classes: [] },
  { id: "maths2", name: "Mathematics", school: S2, teacher: "teacherZ", classes: ["X1"] },
];
const teacher = (id) => ({ id, reach: "teacher", schoolIds: [S1], allSchools: false });
const leader = { id: "leader1", reach: "school", schoolIds: [S1], allSchools: false };
const pairs = (opts) => opts.map((o) => `${o.classId}:${o.subjects.map((s) => s.id).join("+")}`).sort();

test("a teacher sees only the subjects they teach, in the classes those subjects cover", () => {
  // Teacher A teaches Mathematics to 5A and 5B; class teacher of 5A, but English there is teacher B's
  assert.deepEqual(pairs(allowedOptions(teacher("teacherA"), classes, subjects)), ["5A:maths1", "5B:maths1"]);
  // Teacher B: English in 5A and 5B, and Basic Science in 4A through being its class teacher
  assert.deepEqual(pairs(allowedOptions(teacher("teacherB"), classes, subjects)), ["4A:science1", "5A:english1", "5B:english1"]);
});

test("a teacher requesting another teacher's class or subject gets nothing", () => {
  const optsA = allowedOptions(teacher("teacherA"), classes, subjects);
  assert.ok("notFound" in resolveRef(optsA, "4A", (o) => o.classId, (o) => o.className)); // by id
  assert.ok("notFound" in resolveRef(optsA, "Basic 4 A", (o) => o.classId, (o) => o.className)); // by name
  const fiveA = resolveRef(optsA, "basic 5a", (o) => o.classId, (o) => o.className);
  assert.equal(fiveA.found.classId, "5A");
  // Teacher A is 5A's class teacher, but English there belongs to teacher B
  assert.ok("notFound" in resolveRef(fiveA.found.subjects, "English", (s) => s.id, (s) => s.name));
});

test("a request for another school's data gets nothing", () => {
  const optsLeader = allowedOptions(leader, classes, subjects);
  assert.ok(optsLeader.every((o) => o.schoolId === S1));
  assert.ok("notFound" in resolveRef(optsLeader, "X1", (o) => o.classId, (o) => o.className)); // other school's id
  assert.deepEqual(allowedOptions(teacher("teacherZ"), classes, subjects), []); // teacher Z's subject is in school 2
  // Same class name in both schools: only the user's own school's class is a match
  assert.equal(resolveRef(optsLeader, "Basic 5 A", (o) => o.classId, (o) => o.className).found.classId, "5A");
});

test("school leaders see every class and subject in their school; others see nothing", () => {
  assert.deepEqual(pairs(allowedOptions(leader, classes, subjects)), ["4A:science1", "5A:english1+maths1", "5B:english1+maths1"]);
  assert.deepEqual(allowedOptions({ id: "p", reach: "none", schoolIds: [S1], allSchools: false }, classes, subjects), []);
  const admin = allowedOptions({ id: "admin", reach: "school", schoolIds: [], allSchools: true }, classes, subjects);
  assert.equal(admin.length, 4);
});

test("several matching classes ask which one; a single class is used without asking", () => {
  const optsLeader = allowedOptions(leader, classes, subjects);
  assert.deepEqual(resolveRef(optsLeader, "Basic 5", (o) => o.classId, (o) => o.className).ambiguous.sort(), ["Basic 5 A", "Basic 5 B"]);
  const single = allowedOptions(teacher("teacherB"), classes, subjects).filter((o) => o.classId === "4A");
  assert.equal(resolveRef(single, undefined, (o) => o.classId, (o) => o.className).found.classId, "4A");
});

test("an assessment few students sat is left out of the trend", () => {
  const ids = ["a", "b", "c", "d", "e", "f"];
  const nov = ids.map((id) => rec(id, 70, 100, "2026-11-01"));
  const dec = [rec("a", 40, 100, "2026-12-01"), rec("b", 45, 100, "2026-12-01")]; // only 2 of 6 sat it
  const s = summarize(ids, [...nov, ...dec], { trendMinStudents: PERFORMANCE_DATA.trendMinStudents });
  assert.equal(s.trend.leftOut, 1);
  assert.equal(s.trend.direction, "not enough data"); // one usable point left, no "declining" from 2 pupils
  const notes = dataNotes(s, { ...PERFORMANCE_DATA, now: new Date("2026-12-10"), topicAsked: false, topicDataFound: false }).join(" ");
  assert.match(notes, /left out of the trend/);
});

test("labels are restored even with non-breaking spaces and shortened lists", () => {
  const names = new NameRegistry();
  ["Ada Obi", "Bayo Ade", "Chi Eze", "Dami Ola", "Efe Uche"].forEach((n, i) => names.label(`id${i + 1}`, n));
  assert.equal(names.restore("Student\u202F2 (47 %)"), "Bayo Ade (47 %)");
  assert.equal(names.restore("Student\u00A03 and Student 1"), "Chi Eze and Ada Obi");
  assert.equal(names.restore("Students 1, 2 and 5 are advanced"), "Ada Obi, Bayo Ade and Efe Uche are advanced");
  assert.equal(names.restore("Student 4 & 5 have no scores"), "Dami Ola & Efe Uche have no scores");
  // "2 of 4 assessments" is a count, not a label
  assert.equal(names.restore("Student 3, 2 of 4 assessments"), "Chi Eze, 2 of 4 assessments");
  // an unknown label is left as it is rather than given a wrong name
  assert.equal(names.restore("Student 9"), "Student 9");
  assert.equal(names.restore("Students to watch"), "Students to watch");
});

test("a class or subject only counts as chosen when the user named it", () => {
  assert.ok(classNamedIn("How should I teach fractions to basic 5a?", "Basic 5 A"));
  assert.ok(!classNamedIn("What should I focus on this week?", "JSS 1"));
  assert.ok(!classNamedIn("Help with JSS 1", "JSS 2"));
  assert.ok(subjectNamedIn("what about maths?", "Mathematics"));
  assert.ok(subjectNamedIn("english comprehension", "English"));
  assert.ok(!subjectNamedIn("What should I focus on this week?", "Mathematics"));
});
