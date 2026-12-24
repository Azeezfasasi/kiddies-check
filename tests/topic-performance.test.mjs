import { test } from "node:test";
import assert from "node:assert/strict";
import { percentOfMax, summarizeTopicPerformance } from "../src/utils/topicPerformance.ts";

const roster = [
  { id: "a", name: "Ada Obi", enrollmentNo: "S1" },
  { id: "b", name: "Bola Ade", enrollmentNo: "S2" },
  { id: "c", name: "Chidi Eze", enrollmentNo: "S3" },
];
const rec = (student, score, maxScore, date = "2026-11-02", type = "test", title = "") => ({ student, score, maxScore, date, type, title });

test("a score of 0 counts as 0 and lowers the average", () => {
  const s = summarizeTopicPerformance(roster, [rec("a", 0, 20), rec("b", 20, 20)]);
  assert.equal(s.students.find((x) => x.studentId === "a").percent, 0);
  assert.equal(s.classAverage, 50);
  assert.equal(s.studentsAssessed, 2);
});

test("students with no score are listed, not counted as 0", () => {
  const s = summarizeTopicPerformance(roster, [rec("a", 10, 20)]);
  assert.equal(s.classAverage, 50);
  assert.deepEqual(s.noScore.map((x) => x.studentId), ["b", "c"]);
  assert.equal(s.studentsInClass, 3);
});

test("different maximum scores compare as percentages", () => {
  // 15/20 = 75%, 60/100 = 60% -> student a 67.5%
  const s = summarizeTopicPerformance(roster, [rec("a", 15, 20, "2026-11-02"), rec("a", 60, 100, "2026-11-09", "exam")]);
  const a = s.students[0];
  assert.equal(a.percent, 67.5);
  assert.equal(a.assessed, 2);
  assert.deepEqual(s.assessmentDates, ["2026-11-02", "2026-11-09"]);
});

test("the class average gives each student equal weight", () => {
  // a: 100, 100, 100 -> 100; b: 0 -> 0. Mean of students = 50, not 75
  const s = summarizeTopicPerformance(roster, [rec("a", 10, 10, "2026-11-01"), rec("a", 10, 10, "2026-11-02"), rec("a", 10, 10, "2026-11-03"), rec("b", 0, 10, "2026-11-01")]);
  assert.equal(s.classAverage, 50);
});

test("each assessment is listed with its date, count and average", () => {
  const s = summarizeTopicPerformance(roster, [rec("a", 8, 10, "2026-11-02", "test", "Week 3"), rec("b", 4, 10, "2026-11-02", "test", "week 3"), rec("c", 5, 10, "2026-11-03", "classwork")]);
  assert.deepEqual(s.assessments, [
    { date: "2026-11-02", type: "test", title: "Week 3", studentsAssessed: 2, average: 60 },
    { date: "2026-11-03", type: "classwork", title: "", studentsAssessed: 1, average: 50 },
  ]);
});

test("no records: no average, everyone has no score", () => {
  const s = summarizeTopicPerformance(roster, []);
  assert.equal(s.classAverage, null);
  assert.equal(s.studentsAssessed, 0);
  assert.equal(s.noScore.length, 3);
  assert.deepEqual(s.assessmentDates, []);
});

test("records that can't be a percentage are skipped", () => {
  assert.equal(percentOfMax(5, 0), null);
  assert.equal(percentOfMax(-1, 10), null);
  assert.equal(percentOfMax(null, 10), null);
  assert.equal(percentOfMax(0, 10), 0);
  const s = summarizeTopicPerformance(roster, [rec("a", 5, 0), rec("b", 5, 10)]);
  assert.equal(s.studentsAssessed, 1);
  assert.deepEqual(s.noScore.map((x) => x.studentId), ["a", "c"]);
});

test("a student who left the class keeps their scores, marked as not in the class", () => {
  const others = new Map([["z", { id: "z", name: "Zainab Musa", enrollmentNo: "S9" }]]);
  const s = summarizeTopicPerformance(roster, [rec("z", 7, 10), rec("a", 9, 10)], others);
  assert.deepEqual(s.students.map((x) => [x.studentId, x.inClass]), [["a", true], ["z", false]]);
  assert.equal(s.students[1].name, "Zainab Musa");
  assert.equal(s.noScore.length, 2);
});
