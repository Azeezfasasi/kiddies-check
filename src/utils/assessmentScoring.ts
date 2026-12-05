/**
 * How assessments are scored. Schools set the usual "scored out of" for each assessment type
 * (classwork out of 10, a test out of 30, an exam out of 70…); teachers can still change it for
 * a single assessment. Grades and trends always use the percentage, so scores out of different
 * totals compare fairly.
 */

export const ASSESSMENT_TYPES = [
  { value: "classwork", label: "Classwork" },
  { value: "assignment", label: "Assignment" },
  { value: "test", label: "Test" },
  { value: "exam", label: "Exam" },
  { value: "project", label: "Project" },
  { value: "participation", label: "Participation" },
] as const;

export type AssessmentType = (typeof ASSESSMENT_TYPES)[number]["value"];
export type MaxScores = Record<AssessmentType, number>;

export const DEFAULT_MAX_SCORES: MaxScores = {
  classwork: 100,
  assignment: 100,
  test: 100,
  exam: 100,
  project: 100,
  participation: 100,
};

export const MAX_SCORE_LIMIT = 1000;

/** A valid "scored out of": a number above 0, at most 1000, up to one decimal place. */
export function cleanMaxScore(v: unknown): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_SCORE_LIMIT) return null;
  return Math.round(n * 10) / 10;
}

/** A complete set of maximums from whatever was stored or sent (missing ones fall back to 100). */
export function resolveMaxScores(stored: unknown): MaxScores {
  const s = (stored && typeof stored === "object" ? stored : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_MAX_SCORES };
  for (const t of ASSESSMENT_TYPES) out[t.value] = cleanMaxScore(s[t.value]) ?? DEFAULT_MAX_SCORES[t.value];
  return out;
}

export const percentOf = (score: number, maxScore: number) => (maxScore > 0 ? Math.round((score / maxScore) * 10000) / 100 : 0);

/** Grade from a percentage (never the raw score), using the school's scale (WAEC by default). */
export function gradeFromPercent(pct: number, scale?: GradeBand[]) {
  return gradeBandFor(pct, scale).grade;
}

// ---------------------------------------------------------------------------------------------
// Grading scale: each school sets its own bands (grade, the percentage it starts at, a remark)

export type GradeBand = { grade: string; min: number; remark: string };

/** Standard WAEC scale, used until a school sets its own. */
export const WAEC_SCALE: GradeBand[] = [
  { grade: "A1", min: 75, remark: "Excellent" },
  { grade: "B2", min: 70, remark: "Very good" },
  { grade: "B3", min: 65, remark: "Good" },
  { grade: "C4", min: 60, remark: "Credit" },
  { grade: "C5", min: 55, remark: "Credit" },
  { grade: "C6", min: 50, remark: "Credit" },
  { grade: "D7", min: 45, remark: "Pass" },
  { grade: "E8", min: 40, remark: "Pass" },
  { grade: "F9", min: 0, remark: "Fail" },
];

export const SIMPLE_SCALE: GradeBand[] = [
  { grade: "A", min: 70, remark: "Excellent" },
  { grade: "B", min: 60, remark: "Very good" },
  { grade: "C", min: 50, remark: "Good" },
  { grade: "D", min: 45, remark: "Fair" },
  { grade: "E", min: 40, remark: "Pass" },
  { grade: "F", min: 0, remark: "Fail" },
];

export const GRADE_PRESETS = [
  { key: "waec", label: "WAEC (A1–F9)", bands: WAEC_SCALE },
  { key: "simple", label: "A–F", bands: SIMPLE_SCALE },
] as const;

export const MAX_BANDS = 12;

/**
 * Check a scale sent by a school. Returns the bands sorted from highest to lowest, or a list of
 * problems. The lowest band always starts at 0 so every score gets a grade.
 */
export function validateGradeScale(raw: unknown): { bands: GradeBand[]; problems: string[] } {
  const problems: string[] = [];
  if (!Array.isArray(raw) || raw.length === 0) return { bands: [], problems: ["Add at least one grade"] };
  if (raw.length > MAX_BANDS) problems.push(`Use at most ${MAX_BANDS} grades`);
  const bands: GradeBand[] = raw.slice(0, MAX_BANDS).map((b) => {
    const o = (b && typeof b === "object" ? b : {}) as Record<string, unknown>;
    return { grade: String(o.grade ?? "").trim().slice(0, 6), min: Number(o.min), remark: String(o.remark ?? "").trim().slice(0, 30) };
  });
  bands.forEach((b, i) => {
    if (!b.grade) problems.push(`Grade ${i + 1} needs a name (e.g. A or A1)`);
    if (!Number.isFinite(b.min) || b.min < 0 || b.min > 100) problems.push(`${b.grade || `Grade ${i + 1}`}: the starting percentage must be from 0 to 100`);
  });
  const names = bands.map((b) => b.grade.toLowerCase()).filter(Boolean);
  if (new Set(names).size !== names.length) problems.push("Each grade name must be different");
  const mins = bands.map((b) => b.min).filter(Number.isFinite);
  if (new Set(mins).size !== mins.length) problems.push("Two grades start at the same percentage");
  bands.sort((a, b) => b.min - a.min);
  if (!problems.length && bands[bands.length - 1].min !== 0) problems.push(`The lowest grade (${bands[bands.length - 1].grade}) must start at 0% so every score gets a grade`);
  return { bands: bands.map((b) => ({ ...b, min: Math.round(b.min * 10) / 10 })), problems };
}

/** A stored scale, or the WAEC default when none (or an invalid one) is stored. */
export function resolveGradeScale(stored: unknown): GradeBand[] {
  const { bands, problems } = validateGradeScale(stored);
  return problems.length ? WAEC_SCALE : bands;
}

/** The band a percentage falls in, using the school's scale (highest band first). */
export function gradeBandFor(pct: number, scale: GradeBand[] = WAEC_SCALE): GradeBand {
  const sorted = [...scale].sort((a, b) => b.min - a.min);
  return sorted.find((b) => pct >= b.min) || sorted[sorted.length - 1];
}

/** "70–100%", "60–69.9%"… for showing a scale. */
export function bandRanges(scale: GradeBand[]) {
  const sorted = [...scale].sort((a, b) => b.min - a.min);
  return sorted.map((b, i) => {
    const upper = i === 0 ? 100 : Math.round((sorted[i - 1].min - (Number.isInteger(sorted[i - 1].min) && Number.isInteger(b.min) ? 1 : 0.1)) * 10) / 10;
    return { ...b, range: `${b.min}–${upper}%` };
  });
}
