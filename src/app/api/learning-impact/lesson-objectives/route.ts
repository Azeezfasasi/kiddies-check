import { withAudit } from "@/app/server/lib/audit";
import { featureGateForUserId } from "@/app/server/lib/schoolFeatures";
import { verifiedUserId } from "@/app/server/lib/requireAccess";
import { type NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/utils/db";
import LessonObjectiveRating from "@/app/server/models/LessonObjectiveRating";
import User from "@/app/server/models/User";
import Class from "@/app/server/models/Class";
import Subject from "@/app/server/models/Subject";
import { checkSchoolAccess } from "@/app/server/utils/learningImpactAccess";

async function checkAccess(userId, schoolId) {
  return checkSchoolAccess(userId, schoolId);
}

// GET /api/learning-impact/lesson-objectives?schoolId=...
export async function GET(req: NextRequest) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const teacherId = req.nextUrl.searchParams.get("teacherId");
    const classId = req.nextUrl.searchParams.get("classId");
    const subjectId = req.nextUrl.searchParams.get("subjectId");
    const week = req.nextUrl.searchParams.get("week");
    const year = req.nextUrl.searchParams.get("year");

    if (!userId || !schoolId) {
      return NextResponse.json(
        { error: "User and school information required" },
        { status: 401 }
      );
    }

    const hasAccess = await checkAccess(userId, schoolId);
    if (!hasAccess) {
      return NextResponse.json({ error: "Access denied: You are not authorized to access this" }, { status: 403 });
    }
    const locked = await featureGateForUserId(req, userId, schoolId, "learning-data");
    if (locked) return locked;

    const query: Record<string, unknown> = { school: schoolId };
    if (teacherId) query.teacher = teacherId;
    if (classId) query.class = classId;
    if (subjectId) query.subject = subjectId;
    if (week) query.week = parseInt(week);
    if (year) query.year = parseInt(year);

    const ratings = await LessonObjectiveRating.find(query)
      .populate("teacher", "firstName lastName")
      .populate("class", "name")
      .populate("subject", "name")
      .populate("ratedBy", "firstName lastName")
      .sort({ date: -1 });

    return NextResponse.json({ ratings }, { status: 200 });
  } catch (error) {
    console.error("[LessonObjectives GET Error]", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// POST /api/learning-impact/lesson-objectives
async function postHandler(req: NextRequest) {
  try {
    const userId = await verifiedUserId(req);
    const body = await req.json();
    const {
      schoolId,
      teacherId,
      classId,
      subjectId,
      week,
      year,
      date,
      objectives,
      overallRating,
      teachersComment,
      improvementSuggestions,
    } = body;

    if (!userId || !schoolId) {
      return NextResponse.json(
        { error: "User and school information required" },
        { status: 401 }
      );
    }

    const hasAccess = await checkAccess(userId, schoolId);
    if (!hasAccess) {
      return NextResponse.json({ error: "Access denied: You are not authorized to access this" }, { status: 403 });
    }
    const locked = await featureGateForUserId(req, userId, schoolId, "learning-data");
    if (locked) return locked;

    const rating = await LessonObjectiveRating.create({
      teacher: teacherId,
      class: classId,
      subject: subjectId,
      school: schoolId,
      week: week || 1,
      year: year || new Date().getFullYear(),
      date: date || new Date(),
      objectives: objectives || [],
      overallRating,
      teachersComment,
      improvementSuggestions,
      ratedBy: userId,
    });

    const populatedRating = await LessonObjectiveRating.findById(rating._id)
      .populate("teacher", "firstName lastName")
      .populate("class", "name")
      .populate("subject", "name");

    return NextResponse.json(
      { message: "Lesson objective rating created successfully", rating: populatedRating },
      { status: 201 }
    );
  } catch (error) {
    console.error("[LessonObjectives POST Error]", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// PUT /api/learning-impact/lesson-objectives
async function putHandler(req: NextRequest) {
  try {
    const userId = await verifiedUserId(req);
    const body = await req.json();
    const { ratingId, schoolId, objectives, overallRating, teachersComment, improvementSuggestions } = body;

    if (!userId || !schoolId || !ratingId) {
      return NextResponse.json(
        { error: "Rating ID, user, and school information required" },
        { status: 401 }
      );
    }

    const hasAccess = await checkAccess(userId, schoolId);
    if (!hasAccess) {
      return NextResponse.json({ error: "Access denied: You are not authorized to access this" }, { status: 403 });
    }
    const locked = await featureGateForUserId(req, userId, schoolId, "learning-data");
    if (locked) return locked;

    const rating = await LessonObjectiveRating.findOneAndUpdate(
      { _id: ratingId, school: schoolId },
      { objectives, overallRating, teachersComment, improvementSuggestions },
      { new: true }
    )
      .populate("teacher", "firstName lastName")
      .populate("class", "name")
      .populate("subject", "name");

    if (!rating) {
      return NextResponse.json({ error: "Rating not found" }, { status: 404 });
    }

    return NextResponse.json(
      { message: "Lesson objective rating updated successfully", rating },
      { status: 200 }
    );
  } catch (error) {
    console.error("[LessonObjectives PUT Error]", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// DELETE /api/learning-impact/lesson-objectives
async function deleteHandler(req: NextRequest) {
  try {
    const userId = await verifiedUserId(req);
    const { searchParams } = new URL(req.url);
    const ratingId = searchParams.get("ratingId");
    const schoolId = searchParams.get("schoolId");

    if (!userId || !schoolId || !ratingId) {
      return NextResponse.json(
        { error: "Rating ID, user, and school information required" },
        { status: 401 }
      );
    }

    const hasAccess = await checkAccess(userId, schoolId);
    if (!hasAccess) {
      return NextResponse.json({ error: "Access denied: You are not authorized to access this" }, { status: 403 });
    }
    const locked = await featureGateForUserId(req, userId, schoolId, "learning-data");
    if (locked) return locked;

    const rating = await LessonObjectiveRating.findOneAndDelete({
      _id: ratingId,
      school: schoolId,
    });

    if (!rating) {
      return NextResponse.json({ error: "Rating not found" }, { status: 404 });
    }

    return NextResponse.json(
      { message: "Lesson objective rating deleted successfully" },
      { status: 200 }
    );
  } catch (error) {
    console.error("[LessonObjectives DELETE Error]", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}


export const POST = withAudit(postHandler);
export const PUT = withAudit(putHandler);
export const DELETE = withAudit(deleteHandler);
