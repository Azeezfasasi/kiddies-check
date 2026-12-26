import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { withAudit } from "@/app/server/lib/audit";
import { markActivityLogged } from "@/app/server/lib/auditContext";
import { exportAccess, exportInfo, exportPage } from "@/app/server/lib/dataExport";
import ActivityLog from "@/app/server/models/ActivityLog";
import { DATED_SECTIONS, EXPORT_GROUPS, isExportGroup, isExportSection, parseRange } from "@/utils/dataExport";

export const maxDuration = 60;

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status });

/**
 * GET /api/school/export?schoolId=…                 what this person may download, and the term dates
 * GET /api/school/export?schoolId=…&section=…&from=…&to=…&cursor=…   one batch of rows
 * The page builds the Excel file from the batches in the browser.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const q = req.nextUrl.searchParams;
    const schoolId = q.get("schoolId");
    const access = await exportAccess(auth.user, schoolId);
    if ("message" in access) return fail(access.message, access.status);

    const section = q.get("section");
    if (!section) {
      return NextResponse.json({ success: true, who: access.who, sections: access.sections, blocked: access.blocked, ...(await exportInfo(schoolId!)) });
    }
    if (!isExportSection(section)) return fail("Unknown section", 400);
    if (!access.sections.includes(section)) return fail(access.blocked[section] || "You can't download this part of the school's data", 403);
    const range = parseRange(q.get("from"), q.get("to"));
    if ("error" in range) return fail(range.error, 400);
    const dated = DATED_SECTIONS.includes(section);
    const page = await exportPage(section, { schoolId: schoolId!, from: dated ? range.from : null, to: dated ? range.to : null, cursor: q.get("cursor") });
    return NextResponse.json({ success: true, ...page }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[Data export GET]", (error as Error)?.message);
    return fail("The data couldn't be loaded. Please try again.", 500);
  }
}

/**
 * POST /api/school/export { schoolId, groups: ["students", ...], from?, to? }
 * Records the download in Logs (who, what, which dates) before the page starts fetching.
 */
async function postHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const user = auth.user;
    const body = (await req.json().catch(() => ({}))) as { schoolId?: unknown; groups?: unknown; from?: unknown; to?: unknown };
    const access = await exportAccess(user, body.schoolId);
    if ("message" in access) return fail(access.message, access.status);
    const groups = Array.isArray(body.groups) ? [...new Set(body.groups.filter(isExportGroup))] : [];
    if (!groups.length) return fail("Choose at least one thing to download", 400);
    const chosen = EXPORT_GROUPS.filter((g) => groups.includes(g.key));
    // Every part of each chosen group must be allowed
    const refused = chosen.flatMap((g) => g.sections).find((s) => !access.sections.includes(s));
    if (refused) return fail(access.blocked[refused] || "You can't download some of what you chose", 403);
    const range = parseRange(body.from, body.to);
    if ("error" in range) return fail(range.error, 400);

    const info = await exportInfo(String(body.schoolId));
    const dates = chosen.some((g) => g.dated) ? (range.from || range.to ? ` (dates ${range.from || "start"} to ${range.to || "today"})` : " (all dates)") : "";
    await ActivityLog.create({
      user: user._id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      userRole: user.role,
      school: body.schoolId,
      schoolName: info.schoolName,
      action: "export",
      entityType: "school-data",
      entityId: String(body.schoolId),
      entityName: info.schoolName || "School data",
      description: `Downloaded school data as Excel: ${chosen.map((g) => g.label).join(", ")}${dates}`,
    });
    markActivityLogged();
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Data export POST]", (error as Error)?.message);
    return fail("The download couldn't be started. Please try again.", 500);
  }
}

export const POST = withAudit(postHandler);
