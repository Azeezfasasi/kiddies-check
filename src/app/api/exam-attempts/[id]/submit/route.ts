import { withAudit } from "@/app/server/lib/audit";
import { type NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/utils/db";
import ExamAttempt from "@/app/server/models/ExamAttempt";
import ExamQuestion from "@/app/server/models/ExamQuestion";
import Exam from "@/app/server/models/Exam";
import { verifyAttemptToken } from "@/app/server/lib/examAttemptToken";
import { finishAttempt } from "@/app/server/lib/examGrading";

// POST /api/exam-attempts/[id]/submit — marks objective answers immediately. When there's no
// theory to mark, the result goes into Assessment (assessmentType: "exam") so report-card
// auto-population picks it up like any manually recorded assessment.
async function postHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const token = req.headers.get("authorization")?.replace("Bearer ", "");
    const body = await req.json().catch(() => ({}));

    if (!token) {
      return NextResponse.json({ success: false, message: "Missing attempt token" }, { status: 401 });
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
      return NextResponse.json({ success: true, score: attempt.score, maxScore: attempt.maxScore, alreadySubmitted: true }, { status: 200 });
    }

    const exam = await Exam.findById(attempt.exam);
    if (!exam) {
      return NextResponse.json({ success: false, message: "Exam not found" }, { status: 404 });
    }

    const questions = await ExamQuestion.find({ exam: exam._id });
    attempt.submittedAt = new Date();
    attempt.autoSubmitted = Boolean(body.autoSubmitted);
    // Objective answers are marked now; with theory answers to mark, the attempt waits for a
    // teacher and the result (and report card entry) is released once marking is finished
    const r = await finishAttempt(attempt, exam, questions);

    if (!r.complete) {
      return NextResponse.json(
        { success: true, awaitingMarking: true, objectiveScore: r.objectiveScore, objectiveMax: r.objectiveMax, theoryMax: r.theoryMax },
        { status: 200 }
      );
    }
    return NextResponse.json({ success: true, score: r.score, maxScore: r.maxScore, percentageScore: r.percentageScore }, { status: 200 });
  } catch (error) {
    console.error("[Exam Attempt Submit Error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export const POST = withAudit(postHandler);
