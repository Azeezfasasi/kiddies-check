import { type NextRequest, NextResponse } from "next/server";
import { theoryGate } from "@/app/server/lib/examQuestionInput";
import mongoose from "mongoose";
import { withAudit } from "@/app/server/lib/audit";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import { canAccessSchool } from "@/app/server/lib/schoolAccess";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { deleteUnusedExamImages } from "@/app/server/lib/examImages";
import QuestionBankItem from "@/app/server/models/QuestionBankItem";
import { canEditBankItem, QuestionBankError } from "@/app/server/lib/questionBank";
import { presentItems, readQuestion } from "@/app/server/lib/questionBankView";
import { registerTopicNames } from "@/app/server/lib/topics";

// PATCH /api/question-bank/:id  { action: "archive" | "restore" }  or the question's fields
// Only the author, the school's leaders and platform admins can change a bank question.
async function patchHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id } = await params;
    if (!mongoose.isValidObjectId(id)) return NextResponse.json({ success: false, message: "Question not found" }, { status: 404 });
    await connectDB();
    const item = await QuestionBankItem.findById(id);
    if (!item || !(await canAccessSchool(auth.user, String(item.school), "edit"))) {
      return NextResponse.json({ success: false, message: "Question not found" }, { status: 404 });
    }
    const locked = await featureGateFor(req, auth.user, item.school, "cbt");
    if (locked) return locked;
    if (!(await canEditBankItem(auth.user, item))) {
      return NextResponse.json({ success: false, message: "Only the teacher who wrote this question or a school leader can change it" }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    if (body.action === "archive" || body.action === "restore") {
      const archive = body.action === "archive";
      item.set({ archived: archive, archivedAt: archive ? new Date() : null, archivedBy: archive ? auth.user._id : null });
      await item.save();
    } else {
      const next = await readQuestion(body, String(item.school));
      const theoryLocked = await theoryGate(auth.user, item.school, [next]);
      if (theoryLocked) return theoryLocked;
      const clash = await QuestionBankItem.exists({ school: item.school, fingerprint: next.fingerprint, _id: { $ne: item._id } });
      if (clash) throw new QuestionBankError("Another question in the bank is exactly the same", 409);
      const oldImage = item.imagePublicId;
      item.set({ ...next, updatedBy: auth.user._id });
      await item.save();
      await registerTopicNames(item.school, item.subject, item.topics, auth.user._id as never).catch((e) => console.error("[Topic list sync error]", e));
      // Exams keep their own copies, so a replaced diagram is only removed when nothing uses it
      if (oldImage && oldImage !== item.imagePublicId) await deleteUnusedExamImages([oldImage]);
    }
    const [shown] = await presentItems([item.toObject()], auth.user);
    return NextResponse.json({ success: true, item: shown });
  } catch (error) {
    if (error instanceof QuestionBankError) return NextResponse.json({ success: false, message: error.message }, { status: error.status });
    console.error("[Question bank PATCH error]", error);
    return NextResponse.json({ success: false, message: "Couldn't save the question" }, { status: 500 });
  }
}

export const PATCH = withAudit(patchHandler);
