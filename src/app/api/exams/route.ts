import mongoose from "mongoose";
import { bankUpdatesFrom, cleanTopics, isDifficulty, syncExamToBank } from "@/app/server/lib/questionBank";
import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { verifiedUserId } from "@/app/server/lib/requireAccess";
import { type NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/utils/db";
import Exam from "@/app/server/models/Exam";
import ExamQuestion from "@/app/server/models/ExamQuestion";
import Class from "@/app/server/models/Class";
import Subject from "@/app/server/models/Subject";
import User from "@/app/server/models/User";
import { canAccessSchool } from "@/app/server/lib/schoolAccess";
import { questionImageFields } from "@/app/server/lib/examImages";

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function validateQuestions(questions) {
  if (!Array.isArray(questions) || questions.length === 0) {
    return "At least one question is required";
  }
  for (const q of questions) {
    if (!q.text || !q.text.trim()) return "Every question needs text";
    if (!Array.isArray(q.options) || q.options.length < 2) return "Every question needs at least two options";
    if (q.options.filter((o) => o.isCorrect).length !== 1) return "Every question needs exactly one correct option";
    if (q.options.some((o) => !o.text || !o.text.trim())) return "Every option needs text";
  }
  return null;
}

export async function GET(req: NextRequest) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const classId = req.nextUrl.searchParams.get("classId") || "";
    const subjectId = req.nextUrl.searchParams.get("subjectId") || "";
    const status = req.nextUrl.searchParams.get("status") || "";
    const search = req.nextUrl.searchParams.get("search") || "";

    if (!userId || !schoolId) {
      return NextResponse.json({ success: false, message: "User and school information required" }, { status: 400 });
    }

    await connectDB();

    const user = await User.findById(userId);
    if (!user || !(await canAccessSchool(user, schoolId, "view"))) {
      return NextResponse.json({ success: false, message: "Access denied - you are not authorized to access this" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, schoolId, "cbt");
    if (locked) return locked;

    const query: Record<string, unknown> = { school: schoolId };
    if (classId) query.class = classId;
    if (subjectId) query.subject = subjectId;
    if (status) query.status = status;
    if (search) query.title = { $regex: escapeRegex(search), $options: "i" };

    const exams = await Exam.find(query)
      .populate("class", "name level section")
      .populate("subject", "name")
      .populate("createdBy", "firstName lastName")
      .sort({ createdAt: -1 });

    return NextResponse.json({ success: true, exams }, { status: 200 });
  } catch (error) {
    console.error("[Exams GET Error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

async function postHandler(req: NextRequest) {
  try {
    const userId = await verifiedUserId(req);
    const body = await req.json();
    const { schoolId, classId, subjectId, title, term, academicYear, durationMinutes, instructions, questions } = body;

    if (!userId || !schoolId || !classId || !subjectId || !title || !term || !academicYear || !durationMinutes) {
      return NextResponse.json({ success: false, message: "Missing required fields" }, { status: 400 });
    }

    const questionError = validateQuestions(questions);
    if (questionError) {
      return NextResponse.json({ success: false, message: questionError }, { status: 400 });
    }

    await connectDB();

    const user = await User.findById(userId);
    if (!user || !(await canAccessSchool(user, schoolId))) {
      return NextResponse.json({ success: false, message: "Access denied - you are not authorized to access this" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, schoolId, "cbt");
    if (locked) return locked;

    const schoolClass = await Class.findOne({ _id: classId, school: schoolId });
    if (!schoolClass) {
      return NextResponse.json({ success: false, message: "Class not found in this school" }, { status: 404 });
    }

    const subject = await Subject.findOne({ _id: subjectId, school: schoolId });
    if (!subject) {
      return NextResponse.json({ success: false, message: "Subject not found in this school" }, { status: 404 });
    }

    const totalMarks = questions.reduce((sum, q) => sum + (Number(q.marks) || 1), 0);

    const exam = await Exam.create({
      school: schoolId,
      class: classId,
      subject: subjectId,
      title,
      term,
      academicYear,
      createdBy: userId,
      durationMinutes,
      totalMarks,
      instructions: instructions || "",
      status: "draft",
    });

    const saved = await ExamQuestion.insertMany(
      questions.map((q, index) => ({
        exam: exam._id,
        order: index,
        text: q.text,
        ...questionImageFields(q),
        type: q.type === "true-false" ? "true-false" : "single-choice",
        options: q.options.map((o) => ({ text: o.text, isCorrect: Boolean(o.isCorrect) })),
        marks: Number(q.marks) || 1,
        difficulty: isDifficulty(q.difficulty) ? q.difficulty : null,
        topics: cleanTopics(q.topics),
        bankItem: mongoose.isValidObjectId(q.bankItemId) ? q.bankItemId : null,
      }))
    );
    // Every question also goes into the school's question bank
    await syncExamToBank(exam, saved.map((d) => d.toObject()), user, bankUpdatesFrom(questions)).catch((e) => console.error("[Question bank sync error]", e));

    return NextResponse.json({ success: true, exam }, { status: 201 });
  } catch (error) {
    console.error("[Exams POST Error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export const POST = withAudit(postHandler);
