import { ASSESSMENT_TYPES, type AssessmentType } from "@/utils/assessmentScoring";

/**
 * Rules for the stars of the week (school, teacher and student), set by KiddiesCheck on
 * Platform → Stars of the Week Rules. One set for every school. Shared by the server (which
 * picks the winners) and the admin page. The defaults are the original built-in rules.
 */

export const SCHOOL_MEASURES = [
  { key: "present", label: "Pupils present" },
  { key: "marked", label: "Register marked" },
  { key: "assessing", label: "Teachers assessing" },
  { key: "staffPresent", label: "Staff signed in" },
  { key: "staffOnTime", label: "Staff on time" },
] as const;
export const TEACHER_MEASURES = [
  { key: "signedIn", label: "Signed in" },
  { key: "onTime", label: "On time" },
  { key: "marking", label: "Class register marked" },
  { key: "assessing", label: "Assessments recorded" },
] as const;
export type SchoolMeasure = (typeof SCHOOL_MEASURES)[number]["key"];
export type TeacherMeasure = (typeof TEACHER_MEASURES)[number]["key"];
export type StudentTie = "assessments" | "attendance";

export interface StarsRules {
  school: {
    /** 0 = ignore, 1–5 = how much it counts */
    weights: Record<SchoolMeasure, number>;
    /** How many of the counted measures need data */
    minMeasures: number;
    /** Share of the register (pupils x days) that must be marked, 0–100 */
    minMarked: number;
  };
  teacher: {
    weights: Record<TeacherMeasure, number>;
    minMeasures: number;
    /** Days signed in during the week, 0–5 */
    minSignInDays: number;
    minAssessments: number;
    /** Leave out teachers recorded away (sick, leave, duty) on more than this many days; null = no limit */
    maxAwayDays: number | null;
    classTeachersOnly: boolean;
  };
  student: {
    /** Assessment types that count; empty = all */
    types: AssessmentType[];
    minAssessments: number;
    /** Attendance on the days marked, 0–100 (pupils with nothing marked still qualify) */
    minAttendance: number;
    /** Tie-breaks, in order */
    ties: StudentTie[];
  };
}

export const DEFAULT_STARS_RULES: StarsRules = {
  school: { weights: { present: 1, marked: 1, assessing: 1, staffPresent: 1, staffOnTime: 1 }, minMeasures: 3, minMarked: 50 },
  teacher: { weights: { signedIn: 1, onTime: 1, marking: 1, assessing: 1 }, minMeasures: 2, minSignInDays: 0, minAssessments: 0, maxAwayDays: null, classTeachersOnly: false },
  student: { types: [], minAssessments: 2, minAttendance: 80, ties: ["assessments", "attendance"] },
};

const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** Brings any stored or submitted rules into range, filling gaps from the defaults. */
export function normalizeRules(raw: unknown): StarsRules {
  const r = (raw ?? {}) as Partial<StarsRules> & Record<string, never>;
  const d = DEFAULT_STARS_RULES;
  const sw = (r.school?.weights ?? {}) as Partial<Record<SchoolMeasure, number>>;
  const tw = (r.teacher?.weights ?? {}) as Partial<Record<TeacherMeasure, number>>;
  const types = Array.isArray(r.student?.types) ? r.student!.types.filter((t) => ASSESSMENT_TYPES.some((a) => a.value === t)) : d.student.types;
  const ties = Array.isArray(r.student?.ties) ? r.student!.ties.filter((t): t is StudentTie => t === "assessments" || t === "attendance") : d.student.ties;
  const schoolWeights = Object.fromEntries(SCHOOL_MEASURES.map((m) => [m.key, int(sw[m.key], 0, 5, d.school.weights[m.key])])) as StarsRules["school"]["weights"];
  const teacherWeights = Object.fromEntries(TEACHER_MEASURES.map((m) => [m.key, int(tw[m.key], 0, 5, d.teacher.weights[m.key])])) as StarsRules["teacher"]["weights"];
  const schoolCounted = Object.values(schoolWeights).filter((w) => w > 0).length;
  const teacherCounted = Object.values(teacherWeights).filter((w) => w > 0).length;
  const away = r.teacher?.maxAwayDays;
  return {
    school: {
      weights: schoolWeights,
      minMeasures: int(r.school?.minMeasures, 1, Math.max(1, schoolCounted), Math.min(d.school.minMeasures, Math.max(1, schoolCounted))),
      minMarked: int(r.school?.minMarked, 0, 100, d.school.minMarked),
    },
    teacher: {
      weights: teacherWeights,
      minMeasures: int(r.teacher?.minMeasures, 1, Math.max(1, teacherCounted), Math.min(d.teacher.minMeasures, Math.max(1, teacherCounted))),
      minSignInDays: int(r.teacher?.minSignInDays, 0, 5, d.teacher.minSignInDays),
      minAssessments: int(r.teacher?.minAssessments, 0, 50, d.teacher.minAssessments),
      maxAwayDays: away === null || away === undefined || (away as unknown) === "" ? null : int(away, 0, 5, 0),
      classTeachersOnly: typeof r.teacher?.classTeachersOnly === "boolean" ? r.teacher.classTeachersOnly : d.teacher.classTeachersOnly,
    },
    student: {
      types,
      minAssessments: int(r.student?.minAssessments, 1, 20, d.student.minAssessments),
      minAttendance: int(r.student?.minAttendance, 0, 100, d.student.minAttendance),
      ties: ties.length ? [...new Set(ties)] : d.student.ties,
    },
  };
}

/** Problems that make a set of rules unusable (shown to the admin before saving). */
export function rulesProblems(r: StarsRules): string[] {
  const out: string[] = [];
  if (!Object.values(r.school.weights).some((w) => w > 0)) out.push("School of the week needs at least one measure that counts.");
  if (!Object.values(r.teacher.weights).some((w) => w > 0)) out.push("Teacher of the week needs at least one measure that counts.");
  return out;
}

const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const counted = <K extends string>(weights: Record<K, number>, labels: readonly { key: K; label: string }[]) => {
  const used = labels.filter((m) => weights[m.key] > 0);
  const uneven = new Set(used.map((m) => weights[m.key])).size > 1;
  return list(used.map((m) => (uneven ? `${m.label.toLowerCase()} (×${weights[m.key]})` : m.label.toLowerCase())));
};
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The "How it's chosen" text for each award, written from the rules in force. */
export function describeRules(r: StarsRules) {
  const sw = r.school;
  const tw = r.teacher;
  const st = r.student;
  const weightedS = new Set(Object.values(sw.weights).filter((w) => w > 0)).size > 1;
  const weightedT = new Set(Object.values(tw.weights).filter((w) => w > 0)).size > 1;
  const teacherNeeds = [
    `at least ${tw.minMeasures} of these`,
    tw.minSignInDays > 0 ? `signed in on at least ${plural(tw.minSignInDays, "day")}` : "",
    tw.minAssessments > 0 ? `at least ${plural(tw.minAssessments, "assessment")} recorded` : "",
    tw.maxAwayDays !== null ? `away on no more than ${plural(tw.maxAwayDays, "day")}` : "",
    tw.classTeachersOnly ? "class teachers only" : "",
  ].filter(Boolean);
  const typeText = st.types.length ? ` (${list(st.types.map((t) => ASSESSMENT_TYPES.find((a) => a.value === t)?.label.toLowerCase() ?? t))} only)` : "";
  return {
    school: `${weightedS ? "Weighted average" : "Average"} of ${counted(sw.weights, SCHOOL_MEASURES)} for the week. A school needs at least ${sw.minMeasures} of these with data${sw.minMarked > 0 ? `, and at least ${sw.minMarked}% of its register marked` : ""}.`,
    teacher: `${weightedT ? "Weighted average" : "Average"} of ${counted(tw.weights, TEACHER_MEASURES)} (assessments compared with the most active teacher). Needs ${list(teacherNeeds)}, and some activity in the week.`,
    student: `Highest average assessment score in the week${typeText}, with at least ${plural(st.minAssessments, "assessment")}${st.minAttendance > 0 ? ` and at least ${st.minAttendance}% attendance on the days marked` : ""}. Ties go to ${st.ties.map((t) => (t === "assessments" ? "more assessments" : "better attendance")).join(", then ")}.`,
  };
}
