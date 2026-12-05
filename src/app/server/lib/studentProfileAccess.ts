import type { NextRequest } from "next/server";
import { Types } from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { canUseAcademics } from "@/app/server/lib/schoolAccess";
import Student from "@/app/server/models/Student";
import { connectDB } from "@/utils/db";
import { gradeBandFor, percentOf, type GradeBand } from "@/utils/assessmentScoring";

/**
 * Who may open a student's profile: staff of the student's school (academics view) and the
 * student's own parent. Returns the student, or a response to send back.
 */
export async function loadStudentForProfile(req: NextRequest, studentId: string) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  const schoolId = req.nextUrl.searchParams.get("schoolId");
  if (!schoolId || !Types.ObjectId.isValid(schoolId) || !Types.ObjectId.isValid(studentId)) {
    return { response: Response.json({ error: "A valid student and school are required" }, { status: 400 }) };
  }
  await connectDB();
  const student = await Student.findOne({ _id: studentId, school: schoolId }).populate("class", "name section").populate("school", "name");
  if (!student) return { response: Response.json({ error: "Student not found" }, { status: 404 }) };

  const isParent = student.parent && String(student.parent) === String(auth.user._id);
  if (!isParent && !(await canUseAcademics(auth.user, schoolId, "view"))) {
    return { response: Response.json({ error: "Access denied" }, { status: 403 }) };
  }
  return { student, schoolId, user: auth.user };
}

type Scored = { score: number; maxScore?: number; percentage?: number; gradeLevel?: string };

/** Percentage of one assessment, whatever it was scored out of. */
export const pctOfAssessment = (a: Scored) => (typeof a.percentage === "number" ? a.percentage : percentOf(a.score, a.maxScore || 100));

/** The grade an assessment holds on the school's current scale (recomputed if its stored grade isn't on it). */
export function gradeOfAssessment(a: Scored, scale: GradeBand[]) {
  const stored = a.gradeLevel && scale.find((b) => b.grade.toLowerCase() === String(a.gradeLevel).toLowerCase());
  return stored ? stored.grade : gradeBandFor(pctOfAssessment(a), scale).grade;
}

export const round1 = (n: number) => Math.round(n * 10) / 10;
export const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
