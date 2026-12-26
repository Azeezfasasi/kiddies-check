import { onReportCardPublished } from "@/app/server/lib/whatsapp/alerts";
import { onReportCardPublishedPush } from "@/app/server/lib/push/alerts";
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
      .populate({ path: "createdBy", select: "firstName lastName role" });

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

    return NextResponse.json({ success: true, reportCard }, { status: 200 });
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

    const status = body.status === "published" || body.status === "draft" ? body.status : existing.status;
    const payload: Record<string, unknown> = {
      term,
      academicYear,
      status,
      notes: body.notes ?? existing.notes,
    };

    // Publishing copies the head teacher's sign-off onto the card; going back to draft clears it,
    // so it's signed again (with the then-current sign-off) when republished
    if (status === "published" && (existing.status !== "published" || !existing.signoff)) {
      const settings = await ReportCardSettings.findOne({ school: existing.school }).select("signoff").lean();
      payload.signoff = signoffSnapshot(settings?.signoff);
    } else if (status === "draft") {
      payload.signoff = null;
    }

    if (existing.cardType === "nursery") {
      payload.nurseryData = body.nurseryData || existing.nurseryData;
    } else if (existing.cardType === "secondary") {
      payload.secondaryData = body.secondaryData || existing.secondaryData;
    } else {
      payload.primaryData = body.primaryData || existing.primaryData;
    }

    const updated = await ReportCard.findByIdAndUpdate(id, payload, { new: true })
      .populate({ path: "student", select: "firstName lastName enrollmentNo" })
      .populate({ path: "class", select: "name level section" });

    if (status === "published" && existing.status !== "published" && updated) {
      // WhatsApp alert to the parent. Once per report card: republishing or editing doesn't resend.
      const card = { _id: updated._id, school: existing.school, student: existing.student, term: updated.term, academicYear: updated.academicYear };
      await onReportCardPublished(card).catch((e) => console.error("[Report card WhatsApp]", e?.message));
      // And under the parent's bell / on their phone, whether or not the school uses WhatsApp
      await onReportCardPublishedPush(card).catch((e) => console.error("[Report card push]", e?.message));
    }

    return NextResponse.json({ success: true, reportCard: updated }, { status: 200 });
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
