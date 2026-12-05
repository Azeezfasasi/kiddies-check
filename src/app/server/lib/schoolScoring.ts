import AssessmentSettings from "@/app/server/models/AssessmentSettings";
import { resolveGradeScale, resolveMaxScores, type GradeBand, type MaxScores } from "@/utils/assessmentScoring";

/** A school's scoring setup: usual totals per assessment type, and its grading scale. */
export async function getSchoolScoring(schoolId: unknown): Promise<{ maxScores: MaxScores; gradeScale: GradeBand[] }> {
  const saved = schoolId ? await AssessmentSettings.findOne({ school: schoolId }).select("maxScores gradeScale").lean() : null;
  return { maxScores: resolveMaxScores(saved?.maxScores), gradeScale: resolveGradeScale(saved?.gradeScale) };
}
