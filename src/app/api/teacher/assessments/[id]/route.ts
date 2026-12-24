import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { verifiedUserId } from "@/app/server/lib/requireAccess";
import type { NextRequest } from "next/server";
import Assessment from "@/app/server/models/Assessment";
import AssessmentTrend from "@/app/server/models/AssessmentTrend";
import User from "@/app/server/models/User";
import { connectDB } from "@/utils/db";
import { Types } from "mongoose";
import { canUseAcademics } from "@/app/server/lib/schoolAccess";
import { cleanMaxScore, gradeFromPercent, percentOf } from "@/utils/assessmentScoring";
import { getSchoolScoring } from "@/app/server/lib/schoolScoring";
import { checkRecordPlace } from "@/app/server/lib/assessmentInput";
import { topicsForAssessment } from "@/app/server/lib/topics";

async function recalculateTrend(studentId, subjectId, schoolId, year) {
  // Fetch all assessments for this student-subject combination
  const assessments = await Assessment.find({ student: studentId, subject: subjectId, school: schoolId })
    .sort({ date: 1 });

  if (assessments.length === 0) {
    // Delete trend if no assessments
    await AssessmentTrend.deleteOne({ student: studentId, subject: subjectId, school: schoolId, year });
    return null;
  }

  // Percentages, so scores out of different totals (10, 30, 100…) compare fairly
  const scores = assessments.map((a) => (typeof a.percentage === "number" ? a.percentage : (a.score / (a.maxScore || 100)) * 100));
  const averageScore = scores.reduce((a, b) => a + b, 0) / scores.length;
  const highestScore = Math.max(...scores);
  const lowestScore = Math.min(...scores);

  // Calculate trend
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

  const weeklyScores = assessments.map((a) => ({
    week: a.week,
    score: a.score,
    date: a.date,
    assessmentType: a.assessmentType,
  }));

  return {
    averageScore: parseFloat(averageScore.toFixed(2)),
    highestScore,
    lowestScore,
    totalAssessments: assessments.length,
    trend,
    trendPercentage: parseFloat(String(trendPercentage)),
    weeklyScores,
  };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const { id } = await params;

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

    const assessment = await Assessment.findOne({ _id: id, school: schoolId })
      .populate("student", "firstName lastName")
      .populate("subject", "name")
      .populate("class", "name")
      .populate("topics", "name")
      .populate("teacher", "firstName lastName");

    if (!assessment) {
      return Response.json({ error: "Assessment not found" }, { status: 404 });
    }

    return Response.json({ assessment }, { status: 200 });
  } catch (error) {
    console.error("[Assessment Get Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

async function putHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const { id } = await params;
    const {
      studentId,
      subjectId,
      classId,
      week,
      year,
      date,
      score,
      maxScore,
      gradeLevel,
      remarks,
      assessmentType,
      topicIds,
    } = await req.json();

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

    // Check assessment exists
    const assessment = await Assessment.findOne({ _id: id, school: schoolId });
    if (!assessment) {
      return Response.json({ error: "Assessment not found" }, { status: 404 });
    }

    // Score and "scored out of" may both change; the grade always follows the percentage
    // The student must (still) be in the class, and the class and subject at this school
    const finalStudent = studentId || assessment.student;
    const finalClass = classId || assessment.class;
    const finalSubject = subjectId || assessment.subject;
    const moved = [studentId, classId, subjectId].some((v, i) => v && String(v) !== String([assessment.student, assessment.class, assessment.subject][i]));
    if (moved) {
      const place = await checkRecordPlace(schoolId, { studentId: String(finalStudent), classId: String(finalClass), subjectId: String(finalSubject) });
      if ("error" in place) return Response.json({ error: place.error }, { status: 400 });
    }
    // Topics: the ones sent (archived ones already on the record may stay); a new subject drops the old subject's topics
    const subjectChanged = String(finalSubject) !== String(assessment.subject);
    let finalTopics = subjectChanged ? [] : assessment.topics || [];
    if (topicIds !== undefined) {
      const topics = await topicsForAssessment(schoolId, finalSubject, topicIds, subjectChanged ? [] : assessment.topics || []);
      if ("error" in topics) return Response.json({ error: topics.error }, { status: 400 });
      finalTopics = topics.ids;
    }

    const finalScore = score !== undefined ? Number(score) : assessment.score;
    const finalMaxScore = (maxScore !== undefined ? cleanMaxScore(maxScore) : null) ?? assessment.maxScore ?? 100;
    if (!Number.isFinite(finalScore) || finalScore < 0 || finalScore > finalMaxScore) {
      return Response.json({ error: `Score must be between 0 and ${finalMaxScore}` }, { status: 400 });
    }
    const { gradeScale } = await getSchoolScoring(schoolId);
    const finalGradeLevel = gradeFromPercent(percentOf(finalScore, finalMaxScore), gradeScale);
    void gradeLevel; // ignored: always worked out here

    let finalDate = assessment.date;
    if (date) {
      finalDate = new Date(date);
      if (isNaN(finalDate.getTime())) {
        return Response.json({ error: "Invalid date" }, { status: 400 });
      }
    }

    const updatedAssessment = await Assessment.findByIdAndUpdate(
      id,
      {
        student: finalStudent,
        subject: finalSubject,
        class: finalClass,
        ...(finalTopics.length ? { topics: finalTopics } : { $unset: { topics: 1 } }),
        updatedBy: userId,
        week: week ?? assessment.week,
        year: year ?? assessment.year,
        date: finalDate,
        score: finalScore,
        maxScore: finalMaxScore,
        percentage: percentOf(finalScore, finalMaxScore),
        gradeLevel: finalGradeLevel,
        remarks: remarks !== undefined ? remarks : assessment.remarks,
        assessmentType: assessmentType || assessment.assessmentType,
        updatedAt: new Date(),
      },
      { new: true, runValidators: true }
    )
      .populate("student", "firstName lastName")
      .populate("subject", "name")
      .populate("class", "name")
      .populate("topics", "name")
      .populate("teacher", "firstName lastName");

    // Recalculate trend for the new combination, and the old one if the record moved
    const trendKeys = [
      { student: updatedAssessment.student._id, subject: updatedAssessment.subject._id, year: updatedAssessment.year },
      { student: assessment.student, subject: assessment.subject, year: assessment.year },
    ];
    const seen = new Set<string>();

    for (const key of trendKeys) {
      const keyStr = `${key.student}-${key.subject}-${key.year}`;
      if (seen.has(keyStr)) continue;
      seen.add(keyStr);

      const trendData = await recalculateTrend(key.student, key.subject, schoolId, key.year);
      if (trendData) {
        await AssessmentTrend.findOneAndUpdate(
          { student: key.student, subject: key.subject, school: schoolId, year: key.year },
          {
            ...trendData,
            lastUpdate: new Date(),
          },
          { upsert: true }
        );
      }
    }

    return Response.json(
      { message: "Assessment updated successfully", assessment: updatedAssessment },
      { status: 200 }
    );
  } catch (error) {
    console.error("[Assessment Update Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

async function deleteHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const { id } = await params;

    if (!userId || !schoolId) {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    // Validate ObjectId format
    if (!Types.ObjectId.isValid(userId) || !Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(schoolId)) {
      return Response.json({ error: "Invalid ID format" }, { status: 400 });
    }

    // Connect to database FIRST, before any queries
    await connectDB();

    // Staff of this school only (admins and academics platform roles: any school)
    const user = await User.findById(userId);
    if (!(await canUseAcademics(user, schoolId))) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, schoolId, "learning-data");
    if (locked) return locked;

    const assessment = await Assessment.findOne({ _id: id, school: schoolId });
    if (!assessment) {
      return Response.json({ error: "Assessment not found" }, { status: 404 });
    }

    await Assessment.findByIdAndDelete(id);

    // Recalculate trend after deletion
    const trendData = await recalculateTrend(
      assessment.student,
      assessment.subject,
      schoolId,
      assessment.year
    );

    if (trendData) {
      await AssessmentTrend.findOneAndUpdate(
        { student: assessment.student, subject: assessment.subject, school: schoolId, year: assessment.year },
        {
          ...trendData,
          lastUpdate: new Date(),
        },
        { upsert: true }
      );
    }

    return Response.json({ message: "Assessment deleted successfully" }, { status: 200 });
  } catch (error) {
    console.error("[Assessment Delete Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

export const PUT = withAudit(putHandler);
export const DELETE = withAudit(deleteHandler);
