import { approvalOn, teacherSave, tellParents } from "@/app/server/lib/reportCardReview";
import { canApproveReportCards, dataKey, reviewStatus } from "@/utils/reportCardReview";
import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { verifiedUserId } from "@/app/server/lib/requireAccess";
import { type NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/utils/db";
import ReportCard from "@/app/server/models/ReportCard";
import ReportCardSettings from "@/app/server/models/ReportCardSettings";
import { signoffSnapshot } from "@/utils/reportCardSignoff";
import Student from "@/app/server/models/Student";
import Class from "@/app/server/models/Class";
import User from "@/app/server/models/User";
import { can, isAcademicAdmin, withFeature, type AccessLevel } from "@/utils/roles";
import type { PopulatedStudent } from "@/types/populated";

const allowedRoles = withFeature(["admin", "learning-specialist", "school-leader", "teacher"], "report-cards");

// Teachers create and edit report cards; only school leadership (and platform roles with
// report-card edit access) can delete them.
const canDeleteReportCards = (role) =>
  ["admin", "school-leader", "learning-specialist"].includes(role) || can(role, "report-cards", "edit");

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

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await verifiedUserId(req);
    const { id } = await params;

    if (!userId || !id) {
      return NextResponse.json({ success: false, message: "User and report card id required" }, { status: 400 });
    }

    await connectDB();

    const reportCard = await ReportCard.findById(id)
      .populate<{ student: PopulatedStudent }>({ path: "student", select: "firstName lastName enrollmentNo parent" })
      .populate({ path: "class", select: "name level section" })
      .populate({ path: "createdBy", select: "firstName lastName role" })
      .populate({ path: "review.by", select: "firstName lastName" });

    if (!reportCard) {
      return NextResponse.json({ success: false, message: "Report card not found" }, { status: 404 });
    }

    const user = await User.findById(userId);
    if (!user) {
      return NextResponse.json({ success: false, message: "Access denied" }, { status: 403 });
    }

    if (user.role === "parent") {
      const isOwnChild = reportCard.student?.parent?.toString() === userId;
      if (!isOwnChild || reportCard.status !== "published") {
        return NextResponse.json({ success: false, message: "Access denied" }, { status: 403 });
      }
    } else if (!(await canAccessSchool(user, reportCard.school.toString(), "view"))) {
      return NextResponse.json({ success: false, message: "Access denied" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, reportCard.school, "report-cards");
    if (locked) return locked;

    if (user.role === "parent") {
      // Parents only ever get the approved card: never changes waiting for approval or who reviewed it
      const approved = reportCard.toObject();
      for (const k of ["pendingEdit", "pendingStatus", "review", "parentsNotifiedAt"]) delete (approved as Record<string, unknown>)[k];
      return NextResponse.json({ success: true, reportCard: approved }, { status: 200 });
    }
    return NextResponse.json(
      {
        success: true,
        reportCard: { ...reportCard.toObject(), reviewStatus: reviewStatus(reportCard) },
        requireApproval: await approvalOn(reportCard.school),
        canApprove: canApproveReportCards(user.role),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[ReportCard GET by ID Error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

async function putHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await verifiedUserId(req);
    const body = await req.json();
    const { id } = await params;

    if (!userId || !id) {
      return NextResponse.json({ success: false, message: "User and report card id required" }, { status: 400 });
    }

    await connectDB();

    const existing = await ReportCard.findById(id);
    if (!existing) {
      return NextResponse.json({ success: false, message: "Report card not found" }, { status: 404 });
    }

    const user = await User.findById(userId);
    if (!user || !(await canAccessSchool(user, existing.school.toString()))) {
      return NextResponse.json({ success: false, message: "Access denied" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, existing.school, "report-cards");
    if (locked) return locked;

    const term = body.term || existing.term;
    const academicYear = body.academicYear || existing.academicYear;

    // One report card per student, term and academic year
    if (term !== existing.term || academicYear !== existing.academicYear) {
      const duplicate = await ReportCard.exists({
        _id: { $ne: existing._id },
        school: existing.school,
        student: existing.student,
        term,
        academicYear,
      });
      if (duplicate) {
        return NextResponse.json(
          { success: false, message: "A report card already exists for this student, term and academic year" },
          { status: 409 }
        );
      }
    }

    const key = dataKey(existing.cardType);
    const newData = body[key] || existing[key];

    // "Leaders approve report cards": someone who can't approve only saves drafts or sends cards for
    // approval. Their changes to an approved card wait for approval; parents keep the approved card.
    const mustAsk = !canApproveReportCards(user.role) && (await approvalOn(existing.school));
    const asked = mustAsk ? teacherSave(existing.toObject(), body.status, user._id) : null;
    if (asked && "publishedEdit" in asked) {
      const updated = await ReportCard.findByIdAndUpdate(
        id,
        {
          $set: { pendingEdit: { [key]: newData, notes: body.notes ?? existing.notes, term, academicYear }, pendingStatus: "submitted", updatedAt: new Date() },
          $push: { review: asked.push },
        },
        { new: true }
      )
        .populate({ path: "student", select: "firstName lastName enrollmentNo" })
        .populate({ path: "class", select: "name level section" });
      return NextResponse.json(
        { success: true, reportCard: updated && { ...updated.toObject(), reviewStatus: reviewStatus(updated) }, message: "Changes sent for approval. Parents keep seeing the approved card until they're approved." },
        { status: 200 }
      );
    }

    const wanted = body.status === "published" || body.status === "draft" || body.status === "submitted" ? body.status : existing.status;
    const status = asked ? asked.status : wanted;
    const payload: Record<string, unknown> = {
      term,
      academicYear,
      status,
      notes: body.notes ?? existing.notes,
      // Saved directly, so any changes that were waiting are replaced by this version
      pendingEdit: null,
      pendingStatus: null,
    };
    const history: Record<string, unknown>[] = [];
    if (asked && "push" in asked && asked.push) history.push(asked.push);
    if (!asked && status === "published" && (existing.status !== "published" || existing.pendingStatus)) history.push({ action: "approved", by: user._id, at: new Date() });
    if (!asked && status === "submitted" && existing.status !== "submitted") history.push({ action: "submitted", by: user._id, at: new Date() });

    // Publishing copies the head teacher's sign-off onto the card; going back to draft clears it,
    // so it's signed again (with the then-current sign-off) when republished
    if (status === "published" && (existing.status !== "published" || !existing.signoff)) {
      const settings = await ReportCardSettings.findOne({ school: existing.school }).select("signoff").lean();
      payload.signoff = signoffSnapshot(settings?.signoff);
    } else if (status === "draft") {
      payload.signoff = null;
    }

    payload[key] = newData;

    const updated = await ReportCard.findByIdAndUpdate(id, history.length ? { $set: payload, $push: { review: { $each: history } } } : { $set: payload }, { new: true })
      .populate({ path: "student", select: "firstName lastName enrollmentNo" })
      .populate({ path: "class", select: "name level section" });

    if (status === "published" && existing.status !== "published" && updated) {
      // WhatsApp and bell / phone alerts to the parent, once per report card: republishing or editing doesn't resend
      const card = { _id: updated._id, school: existing.school, student: existing.student, term: updated.term, academicYear: updated.academicYear, cardType: existing.cardType, status };
      await tellParents(card).catch((e) => console.error("[Report card alerts]", e?.message));
    }

    return NextResponse.json({ success: true, reportCard: updated && { ...updated.toObject(), reviewStatus: reviewStatus(updated) } }, { status: 200 });
  } catch (error) {
    console.error("[ReportCard PUT Error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

async function deleteHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await verifiedUserId(req);
    const { id } = await params;

    if (!userId || !id) {
      return NextResponse.json({ success: false, message: "User and report card id required" }, { status: 400 });
    }

    await connectDB();

    const reportCard = await ReportCard.findById(id);
    if (!reportCard) {
      return NextResponse.json({ success: false, message: "Report card not found" }, { status: 404 });
    }

    const user = await User.findById(userId);
    if (!user || !(await canAccessSchool(user, reportCard.school.toString()))) {
      return NextResponse.json({ success: false, message: "Access denied" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, reportCard.school, "report-cards");
    if (locked) return locked;

    if (!canDeleteReportCards(user.role)) {
      return NextResponse.json({ success: false, message: "Only school leaders can delete report cards" }, { status: 403 });
    }

    await reportCard.deleteOne();

    return NextResponse.json({ success: true, message: "Report card deleted" }, { status: 200 });
  } catch (error) {
    console.error("[ReportCard DELETE Error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export const PUT = withAudit(putHandler);
export const DELETE = withAudit(deleteHandler);
