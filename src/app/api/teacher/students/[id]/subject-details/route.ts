import type { NextRequest } from "next/server";
import Assessment from "@/app/server/models/Assessment";
import Subject from "@/app/server/models/Subject";
import { getSchoolScoring } from "@/app/server/lib/schoolScoring";
import { gradeOfAssessment, loadStudentForProfile, mean, pctOfAssessment, round1 } from "@/app/server/lib/studentProfileAccess";
import { ASSESSMENT_TYPES, gradeBandFor } from "@/utils/assessmentScoring";

// GET /api/teacher/students/:id/subject-details?schoolId=&subject=<name>  (staff of the school, or the student's parent)
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const subjectName = req.nextUrl.searchParams.get("subject");
    if (!subjectName) return Response.json({ error: "subject is required" }, { status: 400 });
    const loaded = await loadStudentForProfile(req, id);
    if ("response" in loaded) return loaded.response;
    const { schoolId } = loaded;

    const subject = await Subject.findOne({ name: subjectName, school: schoolId }).select("name description").lean();
    if (!subject) return Response.json({ error: "Subject not found" }, { status: 404 });

    const [{ gradeScale }, assessments] = await Promise.all([
      getSchoolScoring(schoolId),
      Assessment.find({ student: id, subject: subject._id, school: schoolId }).sort({ date: -1 }).lean(),
    ]);

    const pcts = assessments.map(pctOfAssessment);
    const average = pcts.length ? round1(mean(pcts)) : null;
    const band = average === null ? null : gradeBandFor(average, gradeScale);

    const byType = ASSESSMENT_TYPES.map((t) => {
      const list = assessments.filter((a) => (a.assessmentType || "assignment") === t.value).map(pctOfAssessment);
      return { type: t.value, label: t.label, count: list.length, average: list.length ? round1(mean(list)) : null };
    }).filter((t) => t.count > 0);

    // Oldest → newest, for the trend line
    const trend = [...assessments].reverse().map((a) => ({ date: a.date, percentage: round1(pctOfAssessment(a)) }));

    return Response.json({
      subjectName: subject.name,
      description: subject.description || "",
      average,
      grade: band?.grade ?? null,
      remark: band?.remark ?? null,
      count: assessments.length,
      highest: pcts.length ? round1(Math.max(...pcts)) : null,
      lowest: pcts.length ? round1(Math.min(...pcts)) : null,
      byType,
      trend,
      assessments: assessments.slice(0, 30).map((a) => ({
        _id: String(a._id),
        type: a.assessmentType,
        score: a.score,
        maxScore: a.maxScore || 100,
        percentage: round1(pctOfAssessment(a)),
        grade: gradeOfAssessment(a, gradeScale),
        date: a.date,
        remarks: a.remarks || "",
      })),
    });
  } catch (error) {
    console.error("Error fetching subject details:", error);
    return Response.json({ error: "Failed to fetch subject details" }, { status: 500 });
  }
}
