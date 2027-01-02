import { approvalOn, teacherSave, tellParents } from "@/app/server/lib/reportCardReview";
import { canApproveReportCards, reviewStatus } from "@/utils/reportCardReview";
import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { verifiedUserId } from "@/app/server/lib/requireAccess";
import { type NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/utils/db";
import ReportCard from "@/app/server/models/ReportCard";
import ReportCardSettings from "@/app/server/models/ReportCardSettings";
import { resolveTypeConfig } from "@/utils/reportCardConfig";
import { cleanSignoff, signoffSnapshot } from "@/utils/reportCardSignoff";
import Student from "@/app/server/models/Student";
import Class from "@/app/server/models/Class";
import User from "@/app/server/models/User";
import { can, isAcademicAdmin, withFeature, type AccessLevel } from "@/utils/roles";
import type { PopulatedNamed, PopulatedStudent } from "@/types/populated";

const allowedRoles = withFeature(["admin", "learning-specialist", "school-leader", "teacher"], "report-cards");

async function canAccessSchool(user, schoolId, level: AccessLevel = "edit") {
  if (!user) return false;
  if (allowedRoles.includes(user.role)) {
    if (isAcademicAdmin(user.role, level) || can(user.role, "report-cards", level)) return true;
    if (user.schoolId && user.schoolId.toString() === schoolId) return true;
    if (user.managedSchools && user.managedSchools.some((id) => id.toString() === schoolId)) return true;
    return false;
  }
  return false;
}

async function postHandler(req: NextRequest) {
  try {
    const userId = await verifiedUserId(req);
    const body = await req.json();

    if (!userId || !body.schoolId || !body.studentId || !body.classId || !body.term || !body.academicYear || !body.cardType) {
      return NextResponse.json({ success: false, message: "Missing required fields" }, { status: 400 });
    }

    await connectDB();

    const user = await User.findById(userId);
    if (!user || !(await canAccessSchool(user, body.schoolId))) {
      return NextResponse.json({ success: false, message: "Access denied" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, body.schoolId, "report-cards");
    if (locked) return locked;

    const student = await Student.findOne({ _id: body.studentId, school: body.schoolId });
    if (!student) {
      return NextResponse.json({ success: false, message: "Student not found in this school" }, { status: 404 });
    }

    const schoolClass = await Class.findOne({ _id: body.classId, school: body.schoolId });
    if (!schoolClass) {
      return NextResponse.json({ success: false, message: "Class not found in this school" }, { status: 404 });
    }

    const existing = await ReportCard.findOne({
      school: body.schoolId,
      student: body.studentId,
      cardType: body.cardType,
      term: body.term,
      academicYear: body.academicYear,
    });

    if (existing) {
      return NextResponse.json({ success: false, message: "A report card already exists for this student, term and academic year" }, { status: 409 });
    }

    const settings = await ReportCardSettings.findOne({ school: body.schoolId }).select(`${body.cardType} signoff`).lean();
    // "Leaders approve report cards": teachers can only save a draft or send it for approval
    const mustAsk = !canApproveReportCards(user.role) && (await approvalOn(body.schoolId));
    const asked = mustAsk ? teacherSave(null, body.status, user._id) : null;
    const status = asked ? asked.status : body.status === "published" ? "published" : "draft";
    const review = asked?.review ?? (status === "published" ? [{ action: "approved", by: user._id, at: new Date() }] : []);

    const reportCard = await ReportCard.create({
      school: body.schoolId,
      student: body.studentId,
      class: body.classId,
      createdBy: userId,
      cardType: body.cardType,
      term: body.term,
      academicYear: body.academicYear,
      status,
      nurseryData: body.cardType === "nursery" ? body.nurseryData || null : null,
      primaryData: body.cardType === "primary" ? body.primaryData || null : null,
      secondaryData: body.cardType === "secondary" ? body.secondaryData || null : null,
      notes: body.notes || "",
      // Snapshot of the school's field settings for this card type (taken on the server)
      fieldConfig: resolveTypeConfig(body.cardType, settings?.[body.cardType]),
      // Published straight away: print the head teacher's sign-off as it is today
      signoff: status === "published" ? signoffSnapshot(settings?.signoff) : null,
      review,
    });

    // WhatsApp alert and bell / phone alert to the parent, once per report card. Never blocks saving.
    if (status === "published") await tellParents(reportCard.toObject()).catch((e) => console.error("[Report card alerts]", e?.message));

    return NextResponse.json({ success: true, reportCard }, { status: 201 });
  } catch (error) {
    console.error("[ReportCards POST Error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const userId = await verifiedUserId(req);
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    const studentName = req.nextUrl.searchParams.get("studentName") || "";
    const className = req.nextUrl.searchParams.get("className") || "";
    const cardType = req.nextUrl.searchParams.get("cardType") || "";

    if (!userId || !schoolId) {
      return NextResponse.json({ success: false, message: "User and school information required" }, { status: 401 });
    }

    await connectDB();

    const user = await User.findById(userId);
    if (!user) {
      return NextResponse.json({ success: false, message: "Access denied" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, schoolId, "report-cards");
    if (locked) return locked;

    const query: Record<string, unknown> = { school: schoolId };

    if (user.role === "parent") {
      const children = await Student.find({ parent: userId, school: schoolId }).select("_id");
      if (!children.length) {
        return NextResponse.json({ success: true, reportCards: [] }, { status: 200 });
      }
      query.student = { $in: children.map((c) => c._id) };
      query.status = "published";
    } else if (!(await canAccessSchool(user, schoolId, "view"))) {
      return NextResponse.json({ success: false, message: "Access denied" }, { status: 403 });
    }

    if (cardType) query.cardType = cardType;

    const reportCards = await ReportCard.find(query)
      // Parents only ever get the approved card: never changes waiting for approval or who reviewed it
      .select(user.role === "parent" ? "-pendingEdit -pendingStatus -review -parentsNotifiedAt" : "")
      .populate({ path: "review.by", select: "firstName lastName" })
      .populate<{ student: PopulatedStudent }>({ path: "student", select: "firstName lastName enrollmentNo" })
      .populate<{ class: PopulatedNamed }>({ path: "class", select: "name level section" })
      .populate({ path: "createdBy", select: "firstName lastName role" })
      .sort({ createdAt: -1 });

    const filtered = reportCards.filter((card) => {
      const studentText = `${card.student?.firstName || ""} ${card.student?.lastName || ""}`.toLowerCase();
      const classText = `${card.class?.name || ""}`.toLowerCase();
      return (!studentName || studentText.includes(studentName.toLowerCase())) && (!className || classText.includes(className.toLowerCase()));
    });

    // Staff see drafts, which preview the school's current sign-off; parents only see published cards
    const signoff =
      user.role === "parent" ? null : cleanSignoff((await ReportCardSettings.findOne({ school: schoolId }).select("signoff").lean())?.signoff);

    const requireApproval = user.role === "parent" ? undefined : await approvalOn(schoolId);
    const list = user.role === "parent" ? filtered : filtered.map((c) => ({ ...c.toObject(), reviewStatus: reviewStatus(c) }));
    return NextResponse.json(
      { success: true, reportCards: list, signoff, ...(requireApproval === undefined ? {} : { requireApproval, canApprove: canApproveReportCards(user.role) }) },
      { status: 200 }
    );
  } catch (error) {
    console.error("[ReportCards GET Error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export const POST = withAudit(postHandler);
