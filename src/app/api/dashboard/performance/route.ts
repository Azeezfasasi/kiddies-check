import { type NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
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

/**
 * Each student's average percentage across their assessments, for two years, worked out by the
 * database in one aggregation (uses the { school, year } index) instead of loading every
 * assessment into the function.
 */
async function studentAveragesByYear(schoolId: string, years: number[]) {
  const rows = await Assessment.aggregate<{ _id: { year: number }; avg: number }>([
    { $match: { school: new mongoose.Types.ObjectId(schoolId), year: { $in: years }, student: { $ne: null } } },
    {
      $group: {
        _id: { year: "$year", student: "$student" },
        avg: { $avg: { $cond: [{ $gt: ["$maxScore", 0] }, { $multiply: [{ $divide: ["$score", "$maxScore"] }, 100] }, 0] } },
      },
    },
  ]);
  return (year: number) => rows.filter((r) => r._id.year === year).map((r) => r.avg);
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
        if (!schoolId || !mongoose.isValidObjectId(schoolId)) {
          return NextResponse.json({ success: false, message: "School ID is required" }, { status: 400 });
        }

        await connectDB();
        // Admins see any school; school staff (leaders, learning specialists, teachers) see their own.
        // The dashboard shows this chart to all of them, so admin-only left it empty for school staff.
        if (!(await canAccessSchool(user, schoolId, "view"))) {
          return NextResponse.json({ success: false, message: "Access denied" }, { status: 403 });
        }
        const currentYear = new Date().getFullYear();
        const averagesFor = await studentAveragesByYear(schoolId, [currentYear, currentYear - 1]);
        const currentAverages = averagesFor(currentYear);
        const previousAverages = averagesFor(currentYear - 1);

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