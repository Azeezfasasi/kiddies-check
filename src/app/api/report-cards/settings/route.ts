import { withAudit } from "@/app/server/lib/audit";
import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { canAccessSchool } from "@/app/server/lib/schoolAccess";
import { connectDB } from "@/utils/db";
import ReportCardSettings from "@/app/server/models/ReportCardSettings";
import { can } from "@/utils/roles";
import { CARD_TYPES, resolveSchoolSettings, resolveTypeConfig } from "@/utils/reportCardConfig";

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

    const saved = await ReportCardSettings.findOne({ school: schoolId }).lean();
    return NextResponse.json(
      {
        success: true,
        settings: resolveSchoolSettings(saved),
        updatedAt: saved?.updatedAt ?? null,
        canEdit: canManageSettings(user.role),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[Report card settings GET error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

// PUT /api/report-cards/settings — save { schoolId, settings: { nursery?, primary?, secondary? } }
async function putHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { user } = auth;

    if (!canManageSettings(user.role)) {
      return NextResponse.json({ success: false, message: "Only school leaders can change report card settings" }, { status: 403 });
    }

    const { schoolId, settings } = await req.json();
    if (!schoolId || !settings || typeof settings !== "object") {
      return NextResponse.json({ success: false, message: "schoolId and settings are required" }, { status: 400 });
    }

    await connectDB();
    if (!(await canAccessSchool(user, schoolId))) {
      return NextResponse.json({ success: false, message: "You can only change settings for your own school" }, { status: 403 });
    }

    // Keep only known groups and fields, with everything else defaulting to on
    const update: Record<string, unknown> = { updatedBy: user._id };
    for (const type of CARD_TYPES) {
      if (settings[type]) update[type] = resolveTypeConfig(type, settings[type]);
    }

    const saved = await ReportCardSettings.findOneAndUpdate(
      { school: schoolId },
      { $set: update, $setOnInsert: { school: schoolId } },
      { new: true, upsert: true }
    ).lean();

    return NextResponse.json(
      { success: true, message: "Report card settings saved", settings: resolveSchoolSettings(saved), updatedAt: saved?.updatedAt },
      { status: 200 }
    );
  } catch (error) {
    console.error("[Report card settings PUT error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export const PUT = withAudit(putHandler);
