import { type NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/utils/db";
import ExamAttempt from "@/app/server/models/ExamAttempt";
import ExamQuestion from "@/app/server/models/ExamQuestion";
import { verifyAttemptToken } from "@/app/server/lib/examAttemptToken";

/** Longest theory answer kept (characters). */
const MAX_THEORY_ANSWER = 10000;

// POST /api/exam-attempts/[id]/answer — autosaves a single answer during a timed sitting.
// Authorized purely by the short-lived attempt token issued at /join, not a user session.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const token = req.headers.get("authorization")?.replace("Bearer ", "");
    const { questionId, selectedOptionId, text } = await req.json();

    if (!token) {
      return NextResponse.json({ success: false, message: "Missing attempt token" }, { status: 401 });
    }
    if (!questionId) {
      return NextResponse.json({ success: false, message: "questionId is required" }, { status: 400 });
    }

    let decoded;
    try {
      decoded = verifyAttemptToken(token);
    } catch (error) {
      return NextResponse.json({ success: false, message: "Your session for this exam has expired" }, { status: 401 });
    }

    if (decoded.attemptId !== id) {
      return NextResponse.json({ success: false, message: "Token does not match this attempt" }, { status: 403 });
    }

    await connectDB();

    const attempt = await ExamAttempt.findById(id);
    if (!attempt) {
      return NextResponse.json({ success: false, message: "Attempt not found" }, { status: 404 });
    }
    if (attempt.status !== "in-progress") {
      return NextResponse.json({ success: false, message: "This exam has already been submitted" }, { status: 409 });
    }

    // The question must belong to this exam (theory answers are typed text, objective ones an option)
    const question = await ExamQuestion.findOne({ _id: questionId, exam: attempt.exam }).select("type options._id").lean<{ type?: string; options: { _id: unknown }[] } | null>();
    if (!question) {
      return NextResponse.json({ success: false, message: "That question isn't part of this exam" }, { status: 400 });
    }
    const theory = question.type === "theory";
    if (!theory && selectedOptionId && !question.options.some((o) => String(o._id) === String(selectedOptionId))) {
      return NextResponse.json({ success: false, message: "That option isn't part of this question" }, { status: 400 });
    }
    const typed = theory ? String(text ?? "").slice(0, MAX_THEORY_ANSWER) : null;

    const existingIndex = attempt.answers.findIndex((a) => a.question.toString() === questionId);
    if (existingIndex >= 0) {
      if (theory) attempt.answers[existingIndex].text = typed;
      else attempt.answers[existingIndex].selectedOptionId = selectedOptionId || null;
    } else {
      attempt.answers.push(theory ? { question: questionId, text: typed } : { question: questionId, selectedOptionId: selectedOptionId || null });
    }

    await attempt.save();

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("[Exam Attempt Answer Error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
