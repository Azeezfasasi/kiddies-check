import { type NextRequest, NextResponse } from "next/server";
import { withAudit } from "@/app/server/lib/audit";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { canMarkExam, readMark } from "@/app/server/lib/examMarking";
import { finishAttempt } from "@/app/server/lib/examGrading";
import { onAttemptGraded } from "@/app/server/lib/whatsapp/alerts";
import { onAttemptGradedPush } from "@/app/server/lib/push/alerts";
import { connectDB } from "@/utils/db";
import Exam from "@/app/server/models/Exam";
import ExamQuestion from "@/app/server/models/ExamQuestion";
import ExamAttempt from "@/app/server/models/ExamAttempt";

const MAX_FEEDBACK = 1000;

/**
 * PUT /api/exam-attempts/[id]/marks  { marks: [{ questionId, marks, feedback }] }
 * Saves a teacher's marks for theory answers (staff sign-in, not the student's exam token).
 * When every answer has a mark the result is released: the attempt is graded, the report card
 * entry is written, and parents can see it. Marks can be changed later; the result follows.
 */
async function putHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const entries = Array.isArray(body?.marks) ? body.marks.slice(0, 200) : [];
    if (!entries.length) return NextResponse.json({ success: false, message: "No marks to save" }, { status: 400 });

    await connectDB();
    const attempt = await ExamAttempt.findById(id);
    if (!attempt) return NextResponse.json({ success: false, message: "Attempt not found" }, { status: 404 });
    if (attempt.status === "in-progress") return NextResponse.json({ success: false, message: "This student hasn't submitted yet" }, { status: 409 });
    const exam = await Exam.findById(attempt.exam);
    if (!exam) return NextResponse.json({ success: false, message: "Exam not found" }, { status: 404 });
    if (!(await canMarkExam(auth.user, exam))) {
      return NextResponse.json({ success: false, message: "Only the exam's teacher, teachers of this class, school leaders and learning specialists can mark it" }, { status: 403 });
    }
    const locked = await featureGateFor(req, auth.user, exam.school, "cbt");
    if (locked) return locked;

    const questions = await ExamQuestion.find({ exam: exam._id });
    const theory = new Map(questions.filter((q) => q.type === "theory").map((q) => [String(q._id), q]));
    const now = new Date();
    for (const e of entries) {
      const q = theory.get(String(e?.questionId));
      if (!q) return NextResponse.json({ success: false, message: "That isn't a theory question in this exam" }, { status: 400 });
      const mark = readMark(e.marks, q.marks);
      if (mark === "invalid") return NextResponse.json({ success: false, message: `Marks must be between 0 and ${q.marks}` }, { status: 400 });
      let answer = attempt.answers.find((a) => String(a.question) === String(q._id));
      if (!answer) {
        attempt.answers.push({ question: q._id, text: null });
        answer = attempt.answers[attempt.answers.length - 1];
      }
      answer.marksAwarded = mark;
      answer.feedback = String(e.feedback ?? "").trim().slice(0, MAX_FEEDBACK);
      answer.markedBy = mark == null ? null : auth.user._id;
      answer.markedAt = mark == null ? null : now;
    }

    const r = await finishAttempt(attempt, exam, questions);
    // Marked after the exam closed: the parent's WhatsApp results alert goes now
    await onAttemptGraded(exam, attempt).catch((e) => console.error("[Exam marks WhatsApp]", e?.message));
    await onAttemptGradedPush(exam, attempt).catch((e) => console.error("[Exam marks push]", e?.message));
    return NextResponse.json({
      success: true,
      status: attempt.status,
      released: r.complete,
      pending: r.pendingTheory,
      score: r.score,
      maxScore: r.maxScore,
      theoryScore: r.theoryScore,
      objectiveScore: r.objectiveScore,
    });
  } catch (error) {
    console.error("[Exam marks PUT error]", error);
    return NextResponse.json({ success: false, message: "Couldn't save the marks" }, { status: 500 });
  }
}

export const PUT = withAudit(putHandler);
