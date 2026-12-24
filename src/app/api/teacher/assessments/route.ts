import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { verifiedUserId } from "@/app/server/lib/requireAccess";
import type { NextRequest } from "next/server";
import Assessment from "@/app/server/models/Assessment";
import AssessmentTrend from "@/app/server/models/AssessmentTrend";
import User from "@/app/server/models/User";
import { connectDB } from "@/utils/db";
import { canUseAcademics } from "@/app/server/lib/schoolAccess";
import { getSchoolScoring } from "@/app/server/lib/schoolScoring";
import { cleanMaxScore, gradeFromPercent, percentOf } from "@/utils/assessmentScoring";
import { checkRecordPlace } from "@/app/server/lib/assessmentInput";
import { topicsForAssessment } from "@/app/server/lib/topics";

// Recalculate trend after assessment creation/update/deletion
async function calculateTrend(studentId, subjectId, schoolId) {
  // Fetch all assessments for this student-subject combination
  const assessments = await Assessment.find({ student: studentId, subject: subjectId, school: schoolId })
    .sort({ date: 1 });

  if (assessments.length === 0) return null;

  // Percentages, so scores out of different totals (10, 30, 100…) compare fairly
  const scores = assessments.map((a) => (typeof a.percentage === "number" ? a.percentage : (a.score / (a.maxScore || 100)) * 100));
  const averageScore = scores.reduce((a, b) => a + b, 0) / scores.length;
  const highestScore = Math.max(...scores);
  const lowestScore = Math.min(...scores);

  // Calculate trend (last 3 vs first 3 assessments)
  let trend = "stable";
  let trendPercentage: number | string = 0;

  if (assessments.length >= 3) {
    const firstThreeAvg = scores.slice(0, 3).reduce((a, b) => a + b, 0) / 3;
    const lastThreeAvg = scores.slice(-3).reduce((a, b) => a + b, 0) / 3;
    const change = lastThreeAvg - firstThreeAvg;

    trendPercentage = ((change / firstThreeAvg) * 100).toFixed(2);

    if (change > 5) trend = "improving";
    else if (change < -5) trend = "declining";
    else trend = "stable";
  }

  return {
    averageScore: parseFloat(averageScore.toFixed(2)),
    highestScore,
    lowestScore,
    totalAssessments: assessments.length,
    trend,
    trendPercentage: parseFloat(String(trendPercentage)),
  };
}

// POST /api/teacher/assessments - Create a new assessment
async function postHandler(req: NextRequest) {
  try {
    const userId = await verifiedUserId(req);
    const { schoolId, studentId, subjectId, classId, week, year, date, score, maxScore, gradeLevel, remarks, assessmentType, topicIds } =
      await req.json();

    if (!userId || !schoolId) {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    await connectDB();

    // Staff of this school only (admins and academics platform roles: any school)
    const user = await User.findById(userId);
    if (!(await canUseAcademics(user, schoolId))) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, schoolId, "learning-data");
    if (locked) return locked;

    // The student must be in this class, and the class and subject at this school
    const place = await checkRecordPlace(schoolId, { studentId, classId, subjectId });
    if ("error" in place) return Response.json({ error: place.error }, { status: 400 });
    const topics = await topicsForAssessment(schoolId, subjectId, topicIds ?? []);
    if ("error" in topics) return Response.json({ error: topics.error }, { status: 400 });

    // Check if assessment already exists for this week
    // const existing = await Assessment.findOne({
    //   student: studentId,
    //   subject: subjectId,
    //   school: schoolId,
    //   week,
    //   year,
    // });

    // if (existing) {
    //   return Response.json({ error: "Assessment for this week already exists" }, { status: 400 });
    // }

    // "Scored out of": the teacher's value, else the school's default for this type
    const type = assessmentType || "assignment";
    const scoring = await getSchoolScoring(schoolId);
    const finalMax = cleanMaxScore(maxScore) ?? scoring.maxScores[type] ?? 100;
    const numericScore = Number(score);
    if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > finalMax) {
      return Response.json({ error: `Score must be between 0 and ${finalMax}` }, { status: 400 });
    }
    // Grade from the percentage, never the raw score (8/10 is 80%, an A1)
    const finalPercentage = percentOf(numericScore, finalMax);
    const finalGradeLevel = gradeFromPercent(finalPercentage, scoring.gradeScale);
    void gradeLevel; // ignored: always worked out here

    const newAssessment = await Assessment.create({
      student: studentId,
      subject: subjectId,
      class: classId,
      school: schoolId,
      week,
      year,
      date: date || new Date(),
      score: numericScore,
      maxScore: finalMax,
      percentage: finalPercentage,
      gradeLevel: finalGradeLevel,
      remarks,
      assessmentType: type,
      teacher: userId,
      updatedBy: userId,
      ...(topics.ids.length ? { topics: topics.ids } : {}),
    });

    // Calculate trend and update AssessmentTrend
    const trendData = await calculateTrend(studentId, subjectId, schoolId);

    if (trendData) {
      const weeklyScores = await Assessment.find({ student: studentId, subject: subjectId, school: schoolId })
        .sort({ date: 1 })
        .lean();

      await AssessmentTrend.findOneAndUpdate(
        { student: studentId, subject: subjectId, school: schoolId, year },
        {
          student: studentId,
          subject: subjectId,
          class: classId,
          school: schoolId,
          year,
          weeklyScores: weeklyScores.map((a) => ({
            week: a.week,
            score: a.score,
            date: a.date,
            assessmentType: a.assessmentType,
          })),
          ...trendData,
          lastUpdate: new Date(),
        },
        { upsert: true, new: true }
      );
    }

    // Populate references after creation
    const populatedAssessment = await Assessment.findById(newAssessment._id)
      .populate("student", "firstName lastName")
      .populate("subject", "name")
      .populate("class", "name")
      .populate("topics", "name");

    return Response.json(
      { message: "Assessment recorded successfully", assessment: populatedAssessment },
      { status: 201 }
    );
  } catch (error) {
    console.error("[Assessments Create Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

// PUT /api/teacher/assessments/:id - Update an existing assessment
export async function GET(req: NextRequest) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const studentId = req.nextUrl.searchParams.get("studentId");
    const subjectId = req.nextUrl.searchParams.get("subjectId");
    const classId = req.nextUrl.searchParams.get("classId");

    if (!userId || !schoolId) {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    await connectDB();

    // Staff of this school only (admins and academics platform roles: any school)
    const user = await User.findById(userId);
    if (!(await canUseAcademics(user, schoolId, "view"))) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, schoolId, "learning-data");
    if (locked) return locked;

    const query: Record<string, unknown> = { school: schoolId };
    if (studentId) query.student = studentId;
    if (subjectId) query.subject = subjectId;
    if (classId) query.class = classId;

    const assessments = await Assessment.find(query)
      .populate("student", "firstName lastName")
      .populate("subject", "name")
      .populate("class", "name")
      .populate("topics", "name")
      .sort({ date: -1 });

    return Response.json({ assessments }, { status: 200 });
  } catch (error) {
    console.error("[Assessments Get Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

export const POST = withAudit(postHandler);
