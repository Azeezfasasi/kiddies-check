import { type NextRequest, NextResponse } from "next/server";
import { authenticate } from "@/app/server/middleware/auth";
import { canAccessSchool } from "@/app/server/lib/schoolAccess";
import Assessment from "@/app/server/models/Assessment";
import { connectDB } from "@/app/server/db/connect";

const categories = [
  { name: "Excellent (75-100)", min: 75, max: 100, fill: "#10b981" },
  { name: "Good (65-74)", min: 65, max: 75, fill: "#3b82f6" },
  { name: "Average (50-64)", min: 50, max: 65, fill: "#f59e0b" },
  { name: "Below Average (40-49)", min: 40, max: 50, fill: "#ef5350" },
  { name: "Poor (<40)", min: 0, max: 40, fill: "#d32f2f" },
];

/** Each student's average percentage across their assessments. */
function studentAverages(assessments) {
  const scoresByStudent = new Map<string, number[]>();
  assessments.forEach((assessment) => {
    const percentage = assessment.maxScore > 0 ? (assessment.score / assessment.maxScore) * 100 : 0;
    const key = assessment.student.toString();
    const scores = scoresByStudent.get(key) || [];
    scores.push(percentage);
    scoresByStudent.set(key, scores);
  });
  return Array.from(scoresByStudent.values()).map((scores) => scores.reduce((sum, score) => sum + score, 0) / scores.length);
}

function buildDistribution(averages: number[]) {
  return categories.map((category) => ({
    name: category.name,
    value: averages.filter((average) => average >= category.min && average < category.max).length,
    fill: category.fill,
  }));
}

/** The real mean of student averages (null when nobody was assessed), plus how many students. */
function summarise(averages: number[]) {
  return {
    averageScore: averages.length ? Math.round(averages.reduce((s, a) => s + a, 0) / averages.length) : null,
    students: averages.length,
  };
}

export async function GET(req: NextRequest) {
  return authenticate(req, async (user) => {
    {
      try {
        const schoolId = req.nextUrl.searchParams.get("schoolId");
        if (!schoolId) {
          return NextResponse.json({ success: false, message: "School ID is required" }, { status: 400 });
        }

        await connectDB();
        // Admins see any school; school staff (leaders, learning specialists, teachers) see their own.
        // The dashboard shows this chart to all of them, so admin-only left it empty for school staff.
        if (!(await canAccessSchool(user, schoolId, "view"))) {
          return NextResponse.json({ success: false, message: "Access denied" }, { status: 403 });
        }
        const currentYear = new Date().getFullYear();
        const [current, previous] = await Promise.all([
          Assessment.find({ school: schoolId, year: currentYear }).select("student score maxScore"),
          Assessment.find({ school: schoolId, year: currentYear - 1 }).select("student score maxScore"),
        ]);

        const currentAverages = studentAverages(current);
        const previousAverages = studentAverages(previous);

        return NextResponse.json({
          success: true,
          currentPerformance: buildDistribution(currentAverages),
          previousPerformanceData: buildDistribution(previousAverages),
          current: { year: currentYear, ...summarise(currentAverages) },
          previous: { year: currentYear - 1, ...summarise(previousAverages) },
        });
      } catch (error) {
        console.error("Dashboard performance error:", error);
        return NextResponse.json({ success: false, message: "Failed to fetch performance data" }, { status: 500 });
      }
    }
  });
}