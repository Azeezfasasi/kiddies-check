import Assessment from "@/app/server/models/Assessment";
import AssessmentTrend from "@/app/server/models/AssessmentTrend";

export function getGradeLevel(score: number) {
  if (score >= 75) return "A1";
  if (score >= 70) return "B2";
  if (score >= 65) return "C4";
  if (score >= 55) return "C5";
  if (score >= 50) return "C6";
  if (score >= 45) return "D7";
  if (score >= 40) return "E8";
  return "F";
}

/** Average, highs and lows, and the direction of a student's scores in one subject. */
async function calculateTrend(studentId, subjectId, schoolId) {
  const assessments = await Assessment.find({ student: studentId, subject: subjectId, school: schoolId }).sort({ date: 1 });
  if (assessments.length === 0) return null;

  // Percentages, so scores out of different totals (10, 30, 100…) compare fairly
  const scores = assessments.map((a) => (typeof a.percentage === "number" ? a.percentage : (a.score / (a.maxScore || 100)) * 100));
  const averageScore = scores.reduce((a, b) => a + b, 0) / scores.length;
  let trend = "stable";
  let trendPercentage = 0;

  // Last three against the first three
  if (assessments.length >= 3) {
    const firstThreeAvg = scores.slice(0, 3).reduce((a, b) => a + b, 0) / 3;
    const lastThreeAvg = scores.slice(-3).reduce((a, b) => a + b, 0) / 3;
    const change = lastThreeAvg - firstThreeAvg;
    trendPercentage = firstThreeAvg ? parseFloat(((change / firstThreeAvg) * 100).toFixed(2)) : 0;
    trend = change > 5 ? "improving" : change < -5 ? "declining" : "stable";
  }

  return {
    averageScore: parseFloat(averageScore.toFixed(2)),
    highestScore: Math.max(...scores),
    lowestScore: Math.min(...scores),
    totalAssessments: assessments.length,
    trend,
    trendPercentage,
  };
}

/** Rebuild the AssessmentTrend for one student and subject after scores change. */
export async function refreshTrend({ studentId, subjectId, schoolId, classId, year }) {
  const trendData = await calculateTrend(studentId, subjectId, schoolId);
  if (!trendData) return;
  const weeklyScores = await Assessment.find({ student: studentId, subject: subjectId, school: schoolId }).sort({ date: 1 }).lean();
  await AssessmentTrend.findOneAndUpdate(
    { student: studentId, subject: subjectId, school: schoolId, year },
    {
      student: studentId,
      subject: subjectId,
      class: classId,
      school: schoolId,
      year,
      weeklyScores: weeklyScores.map((a) => ({ week: a.week, score: a.score, date: a.date, assessmentType: a.assessmentType })),
      ...trendData,
      lastUpdate: new Date(),
    },
    { upsert: true, new: true }
  );
}
