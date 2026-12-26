import { withAudit } from "@/app/server/lib/audit";
import { notifyFeedbackParticipants } from "@/app/server/lib/feedbackNotifications";
import SchoolMember from "@/app/server/models/SchoolMember";
import { verifiedUserId } from "@/app/server/lib/requireAccess";
import type { NextRequest } from "next/server";
import Feedback from "@/app/server/models/Feedback";
import User from "@/app/server/models/User";
import Student from "@/app/server/models/Student";
import { connectDB } from "@/utils/db";
import mongoose from "mongoose";
import { isAcademicAdmin } from "@/utils/roles";
import { canEditFeedbackEntry, withEditFlags } from "@/app/server/lib/feedbackPermissions";


const cleanText = (value) => (typeof value === "string" ? value.trim() : undefined);

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const { id } = await params;

    if (!userId || !schoolId) {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    await connectDB();

    const feedback = await Feedback.findOne({ _id: id, school: schoolId })
      .populate('student', 'firstName lastName enrollmentNo')
      .populate('author', 'firstName lastName avatar role')
      .populate('replies.author', 'firstName lastName avatar role');

    if (!feedback) {
      return Response.json({ error: "Feedback not found" }, { status: 404 });
    }

    // Verify user can access this feedback
    const user = await User.findById(userId);
    if (user.role === 'parent') {
      const student = await Student.findById(feedback.student._id);
      if (!student.parent || student.parent.toString() !== userId) {
        return Response.json({ error: "Access denied" }, { status: 403 });
      }
    }

    return Response.json({ feedback }, { status: 200 });
  } catch (error) {
    console.error("[Get Feedback Detail Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

async function putHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const { id } = await params;
    const { title, comment, category, rating } = await req.json();

    if (!userId || !schoolId) {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    await connectDB();

    const feedback = await Feedback.findOne({ _id: id, school: schoolId });
    if (!feedback) {
      return Response.json({ error: "Feedback not found" }, { status: 404 });
    }

    const user = await User.findById(userId);
    if (!(await canEditFeedbackEntry(user, feedback.author, feedback.student, schoolId))) {
      return Response.json({ error: "You can only edit feedback you wrote or feedback on your own students" }, { status: 403 });
    }

    const newTitle = cleanText(title);
    const newComment = cleanText(comment);
    if (newTitle === "" || newComment === "") {
      return Response.json({ error: "Title and comment can't be empty" }, { status: 400 });
    }

    const textChanged =
      (newTitle !== undefined && newTitle !== feedback.title) || (newComment !== undefined && newComment !== feedback.comment);

    const updatedFeedback = await Feedback.findByIdAndUpdate(
      id,
      {
        ...(newTitle && { title: newTitle }),
        ...(newComment && { comment: newComment }),
        ...(category && { category }),
        ...(rating !== undefined && { rating }),
        ...(textChanged && { editedAt: new Date() }),
        updatedAt: new Date(),
      },
      { new: true }
    ).populate('author', 'firstName lastName avatar role')
      .populate('replies.author', 'firstName lastName avatar role');

    return Response.json(
      { message: "Feedback updated successfully", feedback: (await withEditFlags([updatedFeedback], user, schoolId))[0] },
      { status: 200 }
    );
  } catch (error) {
    console.error("[Update Feedback Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

async function deleteHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const { id } = await params;

    if (!userId || !schoolId) {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    await connectDB();

    const feedback = await Feedback.findOne({ _id: id, school: schoolId });
    if (!feedback) {
      return Response.json({ error: "Feedback not found" }, { status: 404 });
    }

    // Only author or admin can delete
    const user = await User.findById(userId);
    if (feedback.author.toString() !== userId && !isAcademicAdmin(user.role)) {
      return Response.json({ error: "Unauthorized to delete this feedback" }, { status: 403 });
    }

    await Feedback.findByIdAndDelete(id);

    return Response.json({ message: "Feedback deleted successfully" }, { status: 200 });
  } catch (error) {
    console.error("[Delete Feedback Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

async function patchHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const { id } = await params;
    const { action, reply } = await req.json();

    if (!userId || !schoolId) {
      return Response.json({ error: "User and school information required" }, { status: 401 });
    }

    if (!action) {
      return Response.json({ error: "Action is required" }, { status: 400 });
    }

    await connectDB();

    const feedback = await Feedback.findOne({ _id: id, school: schoolId });
    if (!feedback) {
      return Response.json({ error: "Feedback not found" }, { status: 404 });
    }

    const user = await User.findById(userId);
    if (!user) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }

    const student = await Student.findById(feedback.student).select("firstName lastName parent class");

    // Same rules as posting feedback: parents only on their own child, staff only in their school
    if (user.role === "parent") {
      if (!student?.parent || student.parent.toString() !== userId) {
        return Response.json({ error: "Unauthorized to reply to this feedback" }, { status: 403 });
      }
    } else if (!isAcademicAdmin(user.role)) {
      const inSchool =
        (user.schoolId && user.schoolId.toString() === schoolId) ||
        (user.role !== "learning-specialist" && user.managedSchools?.some((s) => s.toString() === schoolId)) ||
        !!(await SchoolMember.exists({ user: user._id, school: schoolId, status: "active" }));
      if (!inSchool) {
        return Response.json({ error: "Access denied" }, { status: 403 });
      }
    }

    if (action === 'add-reply') {
      if (!reply || !reply.comment) {
        return Response.json({ error: "Reply comment is required" }, { status: 400 });
      }

      const newReply = {
        _id: new mongoose.Types.ObjectId(),
        author: userId,
        authorRole: user.role,
        comment: reply.comment,
        createdAt: new Date(),
      };

      feedback.replies.push(newReply);
      await feedback.save();

      // Let the parent, class teacher and original author know (never the person replying)
      if (student) {
        await notifyFeedbackParticipants({ feedback, student, schoolId, actor: user, replyComment: reply.comment, replyId: newReply._id });
      }

      const updatedFeedback = await Feedback.findById(id)
        .populate('author', 'firstName lastName avatar role')
        .populate('replies.author', 'firstName lastName avatar role');

      return Response.json(
        { message: "Reply added successfully", feedback: (await withEditFlags([updatedFeedback], user, schoolId))[0] },
        { status: 200 }
      );
    }

    if (action === 'edit-reply') {
      const replyId = reply?.id;
      const newComment = cleanText(reply?.comment);
      if (!replyId || !newComment) {
        return Response.json({ error: "Reply id and comment are required" }, { status: 400 });
      }

      const existingReply = feedback.replies.id(replyId);
      if (!existingReply) {
        return Response.json({ error: "Reply not found" }, { status: 404 });
      }
      if (!(await canEditFeedbackEntry(user, existingReply.author, feedback.student, schoolId))) {
        return Response.json({ error: "You can only edit replies you wrote or replies on your own students" }, { status: 403 });
      }

      if (existingReply.comment !== newComment) {
        existingReply.comment = newComment;
        existingReply.editedAt = new Date();
        await feedback.save();
      }

      const updatedFeedback = await Feedback.findById(id)
        .populate('author', 'firstName lastName avatar role')
        .populate('replies.author', 'firstName lastName avatar role');

      return Response.json(
        { message: "Reply updated successfully", feedback: (await withEditFlags([updatedFeedback], user, schoolId))[0] },
        { status: 200 }
      );
    }

    return Response.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    console.error("[Feedback Action Error]", error);
    return Response.json({ error: error.message }, { status: 500 });
  }
}

export const PUT = withAudit(putHandler);
export const DELETE = withAudit(deleteHandler);
export const PATCH = withAudit(patchHandler);
