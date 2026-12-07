import type { NextRequest } from "next/server";
import { Types } from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { resolveScope, inScope } from "@/app/server/lib/spotlight/scope";
import { loadCalendar, resolvePeriod, toKey } from "@/app/server/lib/spotlight/period";
import { weekHighlights } from "@/app/server/lib/spotlight/highlights";
import Class from "@/app/server/models/Class";

const fail = (error: string, status: number) => Response.json({ success: false, error }, { status });

/**
 * GET /api/spotlight/highlights?level&id&date
 * Best school (all-schools view only), teacher and student of the working week that
 * contains `date` (default: this week), with the figures behind each pick.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const scope = await resolveScope(auth.user);
    if (!scope) return fail("Spotlight is available to school leaders, directors and administrators.", 403);

    const params = req.nextUrl.searchParams;
    const level = params.get("level") || "network";
    const id = params.get("id");
    const dateParam = params.get("date");
    const date = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : toKey(new Date());
    const week = resolvePeriod("week", date, await loadCalendar());
    const meta = { label: week.label, start: week.start, end: week.end, days: week.days.length };

    if (level === "network") {
      if (!scope.network) return fail("You only have access to one school", 403);
      const data = await weekHighlights("network", scope.schoolIds, null, week);
      return Response.json({ success: true, data: { week: meta, ...data } });
    }
    if (!id || !Types.ObjectId.isValid(id)) return fail("A valid id is required", 400);
    if (level === "school") {
      if (!inScope(scope, id)) return fail("You do not have access to this school", 403);
      const data = await weekHighlights("school", [new Types.ObjectId(id)], null, week);
      return Response.json({ success: true, data: { week: meta, ...data } });
    }
    if (level === "arm") {
      const cls = await Class.findById(id).select("school").lean();
      if (!cls) return fail("Arm not found", 404);
      if (!inScope(scope, cls.school)) return fail("You do not have access to this school", 403);
      const data = await weekHighlights("arm", [cls.school as Types.ObjectId], new Types.ObjectId(id), week);
      return Response.json({ success: true, data: { week: meta, ...data } });
    }
    return fail("level must be network, school or arm", 400);
  } catch (error) {
    console.error("[Spotlight Highlights Error]", error);
    return fail("Failed to load this week's highlights", 500);
  }
}
