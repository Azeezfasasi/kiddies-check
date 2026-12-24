/**
 * Topic performance maths, kept free of imports so the tests run it directly.
 *
 * Every score is first turned into a percentage of its own maximum, so a 15/20 test and a
 * 60/100 exam compare fairly. A student's figure is the mean of their own percentages; the class
 * average is the mean of the students' figures (each student counts once, however many times
 * they were assessed). Blank and absent never reach here: they are not saved as scores.
 */

export type TopicRecord = {
  student: string;
  score: number;
  maxScore: number;
  /** YYYY-MM-DD */
  date: string;
  type?: string;
  title?: string;
};
export type RosterStudent = { id: string; name: string; enrollmentNo?: string };

export type StudentTopicResult = {
  studentId: string;
  name: string;
  enrollmentNo: string;
  /** Mean of this student's percentages, 1 decimal place */
  percent: number;
  assessed: number;
  /** false when the student has scores here but is no longer in the class */
  inClass: boolean;
};
export type TopicAssessment = { date: string; type: string; title: string; studentsAssessed: number; average: number };
export type TopicSummary = {
  classAverage: number | null;
  studentsAssessed: number;
  studentsInClass: number;
  students: StudentTopicResult[];
  noScore: { studentId: string; name: string; enrollmentNo: string }[];
  assessments: TopicAssessment[];
  assessmentDates: string[];
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** A score as a percentage of its maximum, or null when it can't be one. */
export function percentOfMax(score: unknown, maxScore: unknown): number | null {
  if (score === null || score === undefined || score === "") return null;
  const s = Number(score);
  const m = Number(maxScore);
  if (!Number.isFinite(s) || !Number.isFinite(m) || m <= 0 || s < 0) return null;
  return (s / m) * 100;
}

export function summarizeTopicPerformance(roster: RosterStudent[], records: TopicRecord[], others: Map<string, RosterStudent> = new Map()): TopicSummary {
  const inClass = new Map(roster.map((s) => [s.id, s]));
  const byStudent = new Map<string, number[]>();
  const byAssessment = new Map<string, { date: string; type: string; title: string; percents: number[] }>();

  for (const r of records) {
    const pct = percentOfMax(r.score, r.maxScore);
    if (pct === null) continue;
    (byStudent.get(r.student) ?? byStudent.set(r.student, []).get(r.student)!).push(pct);
    const type = r.type || "";
    const title = (r.title || "").trim();
    const key = `${r.date}|${type}|${title.toLowerCase()}`;
    const a = byAssessment.get(key) ?? byAssessment.set(key, { date: r.date, type, title, percents: [] }).get(key)!;
    a.percents.push(pct);
  }

  const students: StudentTopicResult[] = [...byStudent.entries()].map(([id, pcts]) => {
    const who = inClass.get(id) || others.get(id);
    return {
      studentId: id,
      name: who?.name || "Former student",
      enrollmentNo: who?.enrollmentNo || "",
      percent: round1(mean(pcts)),
      assessed: pcts.length,
      inClass: inClass.has(id),
    };
  });
  students.sort((a, b) => Number(b.inClass) - Number(a.inClass) || a.name.localeCompare(b.name));

  const assessments = [...byAssessment.values()]
    .map((a) => ({ date: a.date, type: a.type, title: a.title, studentsAssessed: a.percents.length, average: round1(mean(a.percents)) }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type) || a.title.localeCompare(b.title));

  return {
    classAverage: byStudent.size ? round1(mean([...byStudent.values()].map(mean))) : null,
    studentsAssessed: students.length,
    studentsInClass: roster.length,
    students,
    noScore: roster.filter((s) => !byStudent.has(s.id)).map((s) => ({ studentId: s.id, name: s.name, enrollmentNo: s.enrollmentNo || "" })),
    assessments,
    assessmentDates: [...new Set(assessments.map((a) => a.date))],
  };
}
