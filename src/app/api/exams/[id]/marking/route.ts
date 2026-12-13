import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { canMarkExam } from "@/app/server/lib/examMarking";
import { connectDB } from "@/utils/db";
import Exam from "@/app/server/models/Exam";
import ExamQuestion from "@/app/server/models/ExamQuestion";
import ExamAttempt from "@/app/server/models/ExamAttempt";
import User from "@/app/server/models/User";

/**
 * GET /api/exams/[id]/marking
 * The exam's theory questions (with marking guides) and every submitted attempt's theory answers.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id } = await params;
    await connectDB();
    const exam = await Exam.findById(id).populate("class", "name").populate("subject", "name").lean<Record<string, unknown> & { school: unknown; class: unknown; createdBy?: unknown }>();
    if (!exam) return NextResponse.json({ success: false, message: "Exam not found" }, { status: 404 });
    if (!(await canMarkExam(auth.user, exam))) {
      return NextResponse.json({ success: false, message: "Only the exam's teacher, teachers of this class, school leaders and learning specialists can mark it" }, { status: 403 });
    }
    const locked = await featureGateFor(req, auth.user, exam.school, "cbt");
    if (locked) return locked;

    const questions = await ExamQuestion.find({ exam: id, type: "theory" }).sort({ order: 1 }).select("text imageUrl marks markingGuide order").lean();
    const attempts = await ExamAttempt.find({ exam: id, status: { $in: ["submitted", "graded"] } })
      .populate("student", "firstName lastName enrollmentNo")
      .sort({ submittedAt: 1 })
      .lean<
        {
          _id: unknown;
          student?: { firstName?: string; lastName?: string; enrollmentNo?: string } | null;
          status: string;
          submittedAt?: Date;
          autoSubmitted?: boolean;
          score?: number;
          maxScore?: number;
          objectiveScore?: number | null;
          objectiveMax?: number | null;
          answers: { question: unknown; text?: string | null; marksAwarded?: number | null; feedback?: string; markedBy?: unknown; markedAt?: Date | null }[];
        }[]
      >();
    const inProgress = await ExamAttempt.countDocuments({ exam: id, status: "in-progress" });

    const markerIds = [...new Set(attempts.flatMap((a) => a.answers.map((x) => x.markedBy && String(x.markedBy)).filter(Boolean)))] as string[];
    const markers = new Map(
      (await User.find({ _id: { $in: markerIds } }).select("firstName lastName").lean<{ _id: unknown; firstName?: string; lastName?: string }[]>()).map((u) => [
        String(u._id),
        `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim(),
      ])
    );
    const theoryIds = new Set(questions.map((q) => String(q._id)));

    return NextResponse.json({
      success: true,
      exam: { _id: String(exam._id), title: exam.title, class: exam.class, subject: exam.subject, status: exam.status, format: exam.format || "objective" },
      questions: questions.map((q, i) => ({ _id: String(q._id), label: `B${i + 1}`, text: q.text, imageUrl: q.imageUrl || null, marks: q.marks, markingGuide: q.markingGuide || "" })),
      inProgress,
      attempts: attempts.map((a) => {
        const answers = Object.fromEntries(
          a.answers
            .filter((x) => theoryIds.has(String(x.question)))
            .map((x) => [
              String(x.question),
              { text: x.text || "", marksAwarded: x.marksAwarded ?? null, feedback: x.feedback || "", markedBy: x.markedBy ? markers.get(String(x.markedBy)) || "A teacher" : null, markedAt: x.markedAt || null },
            ])
        );
        const pending = questions.filter((q) => (answers[String(q._id)]?.text || "").trim() && answers[String(q._id)]?.marksAwarded == null).length;
        return {
          _id: String(a._id),
          student: { name: `${a.student?.firstName ?? ""} ${a.student?.lastName ?? ""}`.trim() || "Student", enrollmentNo: a.student?.enrollmentNo || "" },
          status: a.status,
          submittedAt: a.submittedAt,
          autoSubmitted: !!a.autoSubmitted,
          score: a.score,
          maxScore: a.maxScore,
          objectiveScore: a.objectiveScore,
          objectiveMax: a.objectiveMax,
          answers,
          pending,
        };
      }),
    });
  } catch (error) {
    console.error("[Exam marking GET error]", error);
    return NextResponse.json({ success: false, message: "Couldn't load the answers to mark" }, { status: 500 });
  }
}
