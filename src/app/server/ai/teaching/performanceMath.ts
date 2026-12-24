/**
 * Class performance figures for the teaching assistant, worked out in code (never by the AI model).
 *
 * Pure functions: no database and no imports, so the tests run this file directly with Node.
 * Every score is converted to a percentage of its own maximum before anything is compared, and
 * students with no scores are listed separately, never counted as zero.
 */

export type Level = "needs-support" | "on-track" | "advanced";
export type Thresholds = { needsSupportBelow: number; advancedFrom: number };

export type ScoreRecord = {
  student: string;
  score: number;
  maxScore: number;
  date: Date | string;
  /** test, exam, classwork... */
  type?: string | null;
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const dayOf = (d: Date | string) => new Date(d).toISOString().slice(0, 10);
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/**
 * A score as a percentage of its maximum (2 decimal places, like percentOf in utils/assessmentScoring,
 * so 15/20 is exactly 75 rather than 74.99999...), or null when it can't be one (bad or missing numbers).
 */
export function toPercent(score: unknown, maxScore: unknown): number | null {
  const s = Number(score);
  const m = Number(maxScore);
  if (score === null || score === undefined || maxScore === null || maxScore === undefined) return null;
  if (!Number.isFinite(s) || !Number.isFinite(m) || m <= 0 || s < 0) return null;
  return Math.min(Math.round((s / m) * 10000) / 100, 100);
}

/** The level for a percentage: below 50 needs support, 50 to under 75 on track, 75 and above advanced. */
export function levelFor(percent: number, t: Thresholds): Level {
  if (percent < t.needsSupportBelow) return "needs-support";
  if (percent >= t.advancedFrom) return "advanced";
  return "on-track";
}

export type StudentResult = {
  id: string;
  average: number;
  level: Level;
  /** How many of this selection's assessments the student has a score for. */
  assessed: number;
};

export type AssessmentUsed = { date: string; type: string; studentsScored: number; average: number };

export type ClassSummary = {
  studentsInClass: number;
  studentsAssessed: number;
  assessmentCount: number;
  classAverage: number | null;
  spread: { lowest: number; highest: number; standardDeviation: number } | null;
  trend: {
    direction: "improving" | "declining" | "steady" | "not enough data";
    from: number | null;
    to: number | null;
    change: number | null;
    points: AssessmentUsed[];
    /** Recent assessments left out of the trend because too few students sat them. */
    leftOut: number;
  };
  students: StudentResult[];
  groups: { needsSupport: string[]; onTrack: string[]; advanced: string[] };
  /** In the class but with no score in this selection: never counted as zero. */
  missingScores: string[];
  assessments: AssessmentUsed[];
  newestDate: string | null;
  oldestDate: string | null;
};

/**
 * Summarises one class's scores in one subject.
 * An "assessment" is one type on one day (all students' scores for that test). Each student's
 * average is the mean of their own percentages; the class average is the mean of the students'
 * averages, so every student counts equally however many assessments they sat.
 */
export function summarizeClass(input: {
  studentIds: string[];
  records: ScoreRecord[];
  thresholds: Thresholds;
  trendAssessments: number;
  steadyWithin: number;
  /** An assessment sat by fewer students than this (or than half of those assessed, if lower) isn't used for the trend. */
  trendMinStudents?: number;
}): ClassSummary {
  const inClass = new Set(input.studentIds);
  const byStudent = new Map<string, number[]>();
  const byAssessment = new Map<string, { date: string; type: string; percents: number[] }>();

  for (const r of input.records) {
    if (!inClass.has(r.student)) continue;
    const pct = toPercent(r.score, r.maxScore);
    if (pct === null) continue;
    (byStudent.get(r.student) ?? byStudent.set(r.student, []).get(r.student)!).push(pct);
    const date = dayOf(r.date);
    const type = r.type || "assessment";
    const key = `${date}|${type}`;
    const a = byAssessment.get(key) ?? byAssessment.set(key, { date, type, percents: [] }).get(key)!;
    a.percents.push(pct);
  }

  const students: StudentResult[] = [...byStudent.entries()].map(([id, pcts]) => {
    const average = round1(mean(pcts));
    return { id, average, level: levelFor(average, input.thresholds), assessed: pcts.length };
  });
  students.sort((a, b) => a.average - b.average);

  const assessments: AssessmentUsed[] = [...byAssessment.values()]
    .sort((a, b) => (a.date === b.date ? a.type.localeCompare(b.type) : a.date.localeCompare(b.date)))
    .map((a) => ({ date: a.date, type: a.type, studentsScored: a.percents.length, average: round1(mean(a.percents)) }));

  const averages = students.map((s) => s.average);
  const classAverage = averages.length ? round1(mean(averages)) : null;
  const spread = averages.length
    ? {
        lowest: Math.min(...averages),
        highest: Math.max(...averages),
        standardDeviation: round1(Math.sqrt(mean(averages.map((x) => (x - mean(averages)) ** 2)))),
      }
    : null;

  // A test only two pupils sat says little about the class, so it doesn't count towards the trend
  const minStudents = Math.min(input.trendMinStudents ?? 1, Math.max(1, Math.ceil(students.length / 2)));
  const recent = assessments.slice(-input.trendAssessments);
  const points = recent.filter((a) => a.studentsScored >= minStudents);
  const leftOut = recent.length - points.length;
  let trend: ClassSummary["trend"] = { direction: "not enough data", from: null, to: null, change: null, points, leftOut };
  if (points.length >= 2) {
    const from = points[0].average;
    const to = points[points.length - 1].average;
    const change = round1(to - from);
    trend = {
      direction: Math.abs(change) < input.steadyWithin ? "steady" : change > 0 ? "improving" : "declining",
      from,
      to,
      change,
      points,
      leftOut,
    };
  }

  return {
    studentsInClass: inClass.size,
    studentsAssessed: students.length,
    assessmentCount: assessments.length,
    classAverage,
    spread,
    trend,
    students,
    groups: {
      needsSupport: students.filter((s) => s.level === "needs-support").map((s) => s.id),
      onTrack: students.filter((s) => s.level === "on-track").map((s) => s.id),
      advanced: students.filter((s) => s.level === "advanced").map((s) => s.id),
    },
    missingScores: input.studentIds.filter((id) => !byStudent.has(id)),
    assessments,
    newestDate: assessments.length ? assessments[assessments.length - 1].date : null,
    oldestDate: assessments.length ? assessments[0].date : null,
  };
}

/** Plain-language cautions about how far the figures can be trusted. */
export function dataNotes(
  summary: Pick<ClassSummary, "studentsInClass" | "studentsAssessed" | "assessmentCount" | "newestDate" | "missingScores"> & { trend?: Pick<ClassSummary["trend"], "leftOut"> },
  opts: { fewStudents: number; partialCoverage: number; staleAfterDays: number; now: Date; topicDataFound: boolean; topicAsked: boolean }
): string[] {
  const notes: string[] = [];
  if (!summary.assessmentCount) {
    notes.push("No assessments are recorded for this class and subject in the period, so there is no performance data to go on.");
    return notes;
  }
  if (summary.studentsAssessed < opts.fewStudents) notes.push(`Only ${summary.studentsAssessed} student(s) have scores, so the figures may not represent the class.`);
  if (summary.studentsInClass && summary.studentsAssessed / summary.studentsInClass < opts.partialCoverage) {
    notes.push(`Scores cover ${summary.studentsAssessed} of ${summary.studentsInClass} students in the class.`);
  }
  if (summary.newestDate) {
    const days = Math.floor((opts.now.getTime() - new Date(summary.newestDate).getTime()) / 86_400_000);
    if (days > opts.staleAfterDays) notes.push(`The most recent score is ${days} days old, so it may not reflect the class now.`);
  }
  if (summary.assessmentCount === 1) notes.push("Only one assessment is recorded, so there is no trend.");
  if (summary.trend?.leftOut) {
    notes.push(`${summary.trend.leftOut} recent assessment(s) sat by only a few students were left out of the trend; don't draw conclusions from them.`);
  }
  if (opts.topicAsked && !opts.topicDataFound) {
    notes.push("Scores are recorded per subject, not per topic: there is no topic-level data, so no topic strength or weakness can be shown from the data.");
  }
  return notes;
}

// ---------- topic results (from CBT questions tagged with topics) ----------

export type TopicQuestion = {
  id: string;
  topics: string[];
  marks: number;
  type?: string | null;
  correctOptionId?: string | null;
};
export type TopicAnswer = { question: string; selectedOptionId?: string | null; text?: string | null; marksAwarded?: number | null };
export type TopicAttempt = { student: string; answers: TopicAnswer[] };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Whether a question's topic tag matches what was asked (either contains the other, ignoring case and punctuation). */
export function topicMatches(tag: string, asked: string): boolean {
  const a = norm(tag);
  const b = norm(asked);
  return !!a && !!b && (a.includes(b) || b.includes(a));
}

/**
 * Marks earned on one question, following the same rules as the exam's own scoring
 * (lib/examGrading scoreAttempt): the correct option earns the question's marks, a wrong or
 * missing answer earns 0, a blank theory answer earns 0, and a theory answer still waiting for a
 * teacher's mark is left out (null) rather than counted as 0.
 */
export function questionMarks(q: TopicQuestion, answer: TopicAnswer | undefined): number | null {
  if (q.type === "theory") {
    if (!answer?.text?.trim()) return 0;
    if (answer.marksAwarded === null || answer.marksAwarded === undefined) return null;
    return Math.min(Math.max(answer.marksAwarded, 0), q.marks);
  }
  return answer?.selectedOptionId && q.correctOptionId && answer.selectedOptionId === q.correctOptionId ? q.marks : 0;
}

export type TopicResult = {
  topic: string;
  /** The question tags that matched. */
  matchedTags: string[];
  questions: number;
  studentsAnswered: number;
  average: number | null;
  groups: { needsSupport: string[]; onTrack: string[]; advanced: string[] };
};

/** Results per asked topic, from tagged CBT questions. A topic with no tagged questions comes back with questions: 0. */
export function summarizeTopics(topicsAsked: string[], questions: TopicQuestion[], attempts: TopicAttempt[], thresholds: Thresholds): TopicResult[] {
  return topicsAsked.map((topic) => {
    const matching = questions.filter((q) => q.topics.some((t) => topicMatches(t, topic)) && q.marks > 0);
    const matchedTags = [...new Set(matching.flatMap((q) => q.topics.filter((t) => topicMatches(t, topic))))];
    const perStudent = new Map<string, { earned: number; possible: number }>();
    for (const attempt of attempts) {
      const answers = new Map(attempt.answers.map((a) => [a.question, a]));
      for (const q of matching) {
        const earned = questionMarks(q, answers.get(q.id));
        if (earned === null) continue;
        const s = perStudent.get(attempt.student) ?? perStudent.set(attempt.student, { earned: 0, possible: 0 }).get(attempt.student)!;
        s.earned += earned;
        s.possible += q.marks;
      }
    }
    const results = [...perStudent.entries()]
      .map(([id, s]) => ({ id, pct: toPercent(s.earned, s.possible) }))
      .filter((r): r is { id: string; pct: number } => r.pct !== null);
    const level = (l: Level) => results.filter((r) => levelFor(r.pct, thresholds) === l).map((r) => r.id);
    return {
      topic,
      matchedTags,
      questions: matching.length,
      studentsAnswered: results.length,
      average: results.length ? round1(mean(results.map((r) => r.pct))) : null,
      groups: { needsSupport: level("needs-support"), onTrack: level("on-track"), advanced: level("advanced") },
    };
  });
}

// ---------- labels sent to the AI instead of names ----------

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Temporary labels ("Student 1", "Student 2"...) used in place of student names in everything
 * sent to the AI provider, for one request. Earlier messages are relabelled with the same
 * registry (hide), and the reply gets the real names back before it is shown (restore).
 */
export class NameRegistry {
  private labelById = new Map<string, string>();
  private nameByLabel = new Map<string, string>();

  /** The label for this student, given the first time they're seen. */
  label(id: string, name: string): string {
    const existing = this.labelById.get(id);
    if (existing) return existing;
    const label = `Student ${this.labelById.size + 1}`;
    this.labelById.set(id, label);
    this.nameByLabel.set(label, name.trim() || label);
    return label;
  }

  get size() {
    return this.labelById.size;
  }

  /** Replaces real names with their labels (longest names first, whole words, any case). */
  hide(text: string): string {
    const pairs = [...this.nameByLabel.entries()].filter(([label, name]) => name !== label && name.length > 2);
    pairs.sort((a, b) => b[1].length - a[1].length);
    let out = text;
    for (const [label, name] of pairs) out = out.replace(new RegExp(`\\b${escapeRegex(name)}\\b`, "gi"), label);
    return out;
  }

  /**
   * Replaces labels with real names. Models sometimes write the space as a non-breaking one
   * ("Student\u202F8") or shorten a list ("Students 5, 6 and 7", "Student 2 & 16"), so both are
   * handled. A list is only expanded when every number in it is a known label, and a number
   * followed by "of", "%" or "/" (as in "2 of 4 assessments") is never read as a label.
   */
  restore(text: string): string {
    if (!this.nameByLabel.size) return text;
    const name = (n: string) => this.nameByLabel.get(`Student ${n}`);
    const sp = "[\\s\\u00A0\\u2007\\u2009\\u202F]";
    const num = `\\d+(?!${sp}*(?:of\\b|%|/|\\.\\d))`;
    const list = new RegExp(`\\bStudents?${sp}+(${num}(?:${sp}*(?:,|&|and)${sp}*${num})*)\\b`, "g");
    return text.replace(list, (whole, numbers: string) => {
      const ids = numbers.match(/\d+/g) || [];
      if (ids.length > 1 && ids.every((n) => name(n))) return numbers.replace(/\d+/g, (n) => name(n)!);
      const first = ids[0];
      return first && name(first) ? whole.replace(new RegExp(`Students?${sp}+${first}`), name(first)!) : whole;
    });
  }
}
