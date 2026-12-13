import type { NextRequest } from "next/server";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { verifiedUserId } from "@/app/server/lib/requireAccess";
import Student from "@/app/server/models/Student";
import ExamQuestion from "@/app/server/models/ExamQuestion";
import ExamAttempt from "@/app/server/models/ExamAttempt";
import User from "@/app/server/models/User";
import Exam from "@/app/server/models/Exam";
import Subject from "@/app/server/models/Subject";
import Class from "@/app/server/models/Class";
import { connectDB } from "@/utils/db";

// GET /api/parent/exam-results?schoolId= — a parent's own children's graded CBT exam
// attempts, mirroring the scoping used by /api/parent/students.
export async function GET(req: NextRequest) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");

    if (!userId || !schoolId || schoolId === "null" || schoolId === "undefined") {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    const user = await User.findById(userId);
    if (!user) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }
    if (user.role !== "parent") {
      return Response.json({ error: "Only parents can access this resource" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, schoolId, "cbt");
    if (locked) return locked;

    await connectDB();

    const children = await Student.find({ parent: userId, school: schoolId, isActive: true }).select("_id");
    if (!children.length) {
      return Response.json({ results: [] }, { status: 200 });
    }

    const attempts = await ExamAttempt.find({
      student: { $in: children.map((c) => c._id) },
      school: schoolId,
      status: "graded",
    })
      .populate("student", "firstName lastName")
      .populate({
        path: "exam",
        select: "title term academicYear totalMarks subject class",
        populate: [
          { path: "subject", select: "name" },
          { path: "class", select: "name" },
        ],
      })
      .sort({ submittedAt: -1 })
      .lean<Record<string, unknown>[]>();

    // Theory questions: the teacher's marks and comments (parents see only fully marked exams)
    const theoryAttempts = attempts.filter((a) => a.theoryMax);
    const theoryQuestions = theoryAttempts.length
      ? await ExamQuestion.find({ exam: { $in: theoryAttempts.map((a) => (a.exam as { _id: unknown })._id) }, type: "theory" }).sort({ order: 1 }).select("exam text marks").lean<{ _id: unknown; exam: unknown; text: string; marks: number }[]>()
      : [];
    const results = attempts.map(({ answers, shuffle, ...a }) => {
      void shuffle;
      if (!a.theoryMax) return a;
      const byQuestion = new Map(((answers as { question: unknown; marksAwarded?: number | null; feedback?: string; text?: string | null }[]) || []).map((x) => [String(x.question), x]));
      const theory = theoryQuestions
        .filter((q) => String(q.exam) === String((a.exam as { _id: unknown })._id))
        .map((q, i) => {
          const ans = byQuestion.get(String(q._id));
          return { label: `B${i + 1}`, text: q.text, marks: q.marks, marksAwarded: ans?.text?.trim() ? ans?.marksAwarded ?? 0 : 0, answered: !!ans?.text?.trim(), feedback: ans?.feedback || "" };
        });
      return { ...a, theory };
    });

    return Response.json({ results }, { status: 200 });
  } catch (error) {
    console.error("[Parent Exam Results Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}
