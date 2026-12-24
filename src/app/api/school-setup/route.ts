import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import School from "@/app/server/models/School";
import SchoolSetupState from "@/app/server/models/SchoolSetupState";
import { schoolSetup } from "@/app/server/lib/setupChecklist";
import { setupAccess, setupError, setupFail } from "@/app/server/lib/setupAccess";
import { evaluateChecklist, summarizeChecklist } from "@/utils/setupChecklist";

/**
 * GET /api/school-setup?schoolId=...&refresh=1
 * The setup checklist of one school (the one selected in the header), calculated from live data.
 * Cached for up to 5 minutes; refresh=1 recalculates now.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const schoolId = req.nextUrl.searchParams.get("schoolId");
    await connectDB();
    const access = await setupAccess(auth.user, schoolId);
    if (!access.ok) return setupFail(access.status, access.message);

    const [school, setup, state] = await Promise.all([
      School.findById(schoolId).select("name").lean<{ name?: string } | null>(),
      schoolSetup(schoolId!, { refresh: req.nextUrl.searchParams.get("refresh") === "1" }),
      SchoolSetupState.findOne({ school: schoolId }).select("cardHidden").lean<{ cardHidden?: { user: unknown; until: Date }[] } | null>(),
    ]);
    if (!school) return setupFail(404, "School not found");

    const items = evaluateChecklist(setup.facts, setup.levels, auth.user.role, { canEdit: access.canEdit });
    const hidden = state?.cardHidden?.find((h) => String(h.user) === String(auth.user._id) && new Date(h.until).getTime() > Date.now());
    return NextResponse.json({
      success: true,
      school: { id: schoolId, name: school.name || "" },
      checkedAt: new Date(setup.at).toISOString(),
      canEdit: access.canEdit,
      items,
      summary: summarizeChecklist(items),
      cardHiddenUntil: hidden ? new Date(hidden.until).toISOString() : null,
    });
  } catch (error) {
    return setupError(error);
  }
}
