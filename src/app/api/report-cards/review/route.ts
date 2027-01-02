import mongoose from "mongoose";
import { type NextRequest, NextResponse } from "next/server";
import { withAudit } from "@/app/server/lib/audit";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { canAccessSchool } from "@/app/server/lib/schoolAccess";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { connectDB } from "@/utils/db";
import ReportCard from "@/app/server/models/ReportCard";
import { approvalOn, approveCards, missingOf, returnCards, ReviewError } from "@/app/server/lib/reportCardReview";
import { canApproveReportCards, reviewStatus } from "@/utils/reportCardReview";

const MAX = 200;

/**
 * POST /api/report-cards/review
 *   { schoolId, ids: [...], action: "check" }            what approving would do (nothing changes)
 *   { schoolId, ids: [...], action: "approve" }          approve cards awaiting approval
 *   { schoolId, ids: [...], action: "return", reason }   send them back to the teacher
 * School leaders and learning specialists (and KiddiesCheck admins) only. Approving shows the card
 * to parents straight away and tells them once.
 */
async function postHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { user } = auth;
    const body = await req.json().catch(() => ({}));
    const { schoolId, action } = body;
    const ids: string[] = Array.isArray(body.ids) ? [...new Set<string>(body.ids.map(String))] : [];
    if (typeof schoolId !== "string" || !mongoose.isValidObjectId(schoolId)) return NextResponse.json({ success: false, message: "schoolId is required" }, { status: 400 });
    if (!ids.length) return NextResponse.json({ success: false, message: "Choose at least one report card" }, { status: 400 });
    if (ids.length > MAX) return NextResponse.json({ success: false, message: `Choose up to ${MAX} report cards at a time` }, { status: 400 });

    await connectDB();
    if (!canApproveReportCards(user.role) || !(await canAccessSchool(user, schoolId, "edit"))) {
      return NextResponse.json({ success: false, message: "Only school leaders and learning specialists can approve report cards" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, schoolId, "report-cards");
    if (locked) return locked;

    if (action === "check") {
      const cards = await ReportCard.find({ _id: { $in: ids.filter((x) => mongoose.isValidObjectId(x)) }, school: schoolId })
        .populate({ path: "student", select: "firstName lastName parent" })
        .populate({ path: "class", select: "name" })
        .lean<Record<string, never>[]>();
      const rows = cards.map((c) => {
        const student = c.student as { firstName?: string; lastName?: string; parent?: unknown } | null;
        return {
          id: String(c._id),
          student: [student?.firstName, student?.lastName].filter(Boolean).join(" "),
          className: (c.class as { name?: string } | null)?.name ?? "",
          reviewStatus: reviewStatus(c),
          missing: missingOf(c as never),
          hasParent: !!student?.parent,
          changesToApproved: (c as { status?: string }).status === "published",
        };
      });
      return NextResponse.json({
        success: true,
        requireApproval: await approvalOn(schoolId),
        // Approving always shows the card to parents straight away (changes replace the version they see)
        parentsSeeStraightAway: true,
        cards: rows,
        ready: rows.filter((r) => r.reviewStatus === "awaiting").length,
      });
    }

    const outcomes =
      action === "approve" ? await approveCards(user, schoolId, ids) : action === "return" ? await returnCards(user, schoolId, ids, String(body.reason ?? "")) : null;
    if (!outcomes) return NextResponse.json({ success: false, message: "Unknown action" }, { status: 400 });
    const done = outcomes.filter((o) => o.ok).length;
    const word = action === "approve" ? "approved" : "sent back";
    return NextResponse.json({
      success: true,
      done,
      skipped: outcomes.filter((o) => !o.ok),
      message: done === 0 ? `Nothing was ${word}: ${outcomes[0]?.message ?? "no cards"}.` : `${done} report card${done === 1 ? "" : "s"} ${word}.`,
    });
  } catch (error) {
    if (error instanceof ReviewError) return NextResponse.json({ success: false, message: error.message }, { status: error.status });
    console.error("[Report card review error]", error);
    return NextResponse.json({ success: false, message: "Couldn't save. Please try again." }, { status: 500 });
  }
}

export const POST = withAudit(postHandler);
