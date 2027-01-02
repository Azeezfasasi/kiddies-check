import { withAudit } from "@/app/server/lib/audit";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { canAccessSchool } from "@/app/server/lib/schoolAccess";
import { connectDB } from "@/utils/db";
import ReportCardSettings from "@/app/server/models/ReportCardSettings";
import { can } from "@/utils/roles";
import { CARD_TYPES, resolveSchoolSettings, resolveTypeConfig } from "@/utils/reportCardConfig";
import ReportCard from "@/app/server/models/ReportCard";
import { cleanSignoff, signoffProblems, signoffSnapshot } from "@/utils/reportCardSignoff";
import { canSetReportCardApproval } from "@/utils/reportCardReview";

// School leadership decides which report card fields teachers use
const canManageSettings = (role: string) =>
  ["admin", "school-leader", "learning-specialist"].includes(role) || can(role, "report-cards", "edit");

// GET /api/report-cards/settings?schoolId= — the school's resolved settings (everything on by default)
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { user } = auth;

    const schoolId = req.nextUrl.searchParams.get("schoolId");
    if (!schoolId) {
      return NextResponse.json({ success: false, message: "schoolId is required" }, { status: 400 });
    }

    await connectDB();
    if (!(await canAccessSchool(user, schoolId, "view"))) {
      return NextResponse.json({ success: false, message: "Access denied" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, schoolId, "report-cards");
    if (locked) return locked;

    const saved = await ReportCardSettings.findOne({ school: schoolId }).lean();
    const canEdit = canManageSettings(user.role);
    return NextResponse.json(
      {
        success: true,
        settings: resolveSchoolSettings(saved),
        signoff: cleanSignoff(saved?.signoff),
        // Published cards that went out before the sign-off was set (they show blank lines)
        publishedWithoutSignoff: canEdit
          ? await ReportCard.countDocuments({ school: schoolId, status: "published", signoff: null })
          : 0,
        updatedAt: saved?.updatedAt ?? null,
        canEdit,
        // "Leaders approve report cards": only a school leader can turn it on or off
        requireApproval: !!saved?.requireApproval,
        canSetApproval: canSetReportCardApproval(user.role),
        awaitingApproval: await ReportCard.countDocuments({ school: schoolId, $or: [{ status: "submitted" }, { pendingStatus: "submitted" }] }),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[Report card settings GET error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

// PUT /api/report-cards/settings — save { schoolId, settings?: { nursery?, primary?, secondary? },
//   signoff?, applyToPublished? }. applyToPublished adds the sign-off to published cards that
//   don't have one yet.
async function putHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { user } = auth;

    if (!canManageSettings(user.role)) {
      return NextResponse.json({ success: false, message: "Only school leaders can change report card settings" }, { status: 403 });
    }

    const { schoolId, settings, signoff, applyToPublished, requireApproval } = await req.json();
    const hasSettings = settings && typeof settings === "object";
    if (requireApproval !== undefined && !canSetReportCardApproval(user.role)) {
      return NextResponse.json({ success: false, message: "Only a school leader can turn report card approval on or off" }, { status: 403 });
    }
    if (!schoolId || (!hasSettings && signoff === undefined && !applyToPublished && requireApproval === undefined)) {
      return NextResponse.json({ success: false, message: "schoolId and settings are required" }, { status: 400 });
    }

    await connectDB();
    if (!(await canAccessSchool(user, schoolId))) {
      return NextResponse.json({ success: false, message: "You can only change settings for your own school" }, { status: 403 });
    }
    const locked = await featureGateFor(req, user, schoolId, "report-cards");
    if (locked) return locked;

    // Keep only known groups and fields, with everything else defaulting to on
    const update: Record<string, unknown> = { updatedBy: user._id };
    if (hasSettings) {
      for (const type of CARD_TYPES) {
        if (settings[type]) update[type] = resolveTypeConfig(type, settings[type]);
      }
    }
    if (signoff !== undefined) {
      const clean = cleanSignoff(signoff);
      const problems = signoffProblems(clean);
      if (problems.length) {
        return NextResponse.json({ success: false, message: `To print the sign-off on report cards, add ${problems.join(" and ")}.` }, { status: 400 });
      }
      update.signoff = clean;
    }
    // Turning approval on or off never changes a card: published cards stay published, and cards
    // waiting for approval keep waiting (a leader or learning specialist can still approve them)
    if (requireApproval !== undefined) update.requireApproval = !!requireApproval;

    const saved = await ReportCardSettings.findOneAndUpdate(
      { school: schoolId },
      { $set: update, $setOnInsert: { school: schoolId } },
      { new: true, upsert: true }
    ).lean();

    // Optionally sign the cards that were published before the sign-off existed
    let signedCards = 0;
    if (applyToPublished) {
      const snapshot = signoffSnapshot(saved?.signoff);
      if (!snapshot) {
        return NextResponse.json({ success: false, message: "Turn on the sign-off and add a signature first" }, { status: 400 });
      }
      const result = await ReportCard.updateMany({ school: schoolId, status: "published", signoff: null }, { $set: { signoff: snapshot } });
      signedCards = result.modifiedCount;
    }

    return NextResponse.json(
      {
        success: true,
        message: "Report card settings saved",
        settings: resolveSchoolSettings(saved),
        signoff: cleanSignoff(saved?.signoff),
        signedCards,
        publishedWithoutSignoff: await ReportCard.countDocuments({ school: schoolId, status: "published", signoff: null }),
        updatedAt: saved?.updatedAt,
        requireApproval: !!saved?.requireApproval,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[Report card settings PUT error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export const PUT = withAudit(putHandler);
