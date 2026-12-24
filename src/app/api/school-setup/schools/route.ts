import { type NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import School from "@/app/server/models/School";
import ActivityLog from "@/app/server/models/ActivityLog";
import { allSchoolsSetup } from "@/app/server/lib/setupChecklist";
import { canSeeAllSchools, setupError, setupFail } from "@/app/server/lib/setupAccess";
import { evaluateChecklist, summarizeChecklist, SETUP_ITEMS } from "@/utils/setupChecklist";

type SchoolLean = { _id: Types.ObjectId; name?: string; approvalStatus?: string; isActive?: boolean };

/**
 * GET /api/school-setup/schools?refresh=1
 * Setup progress of every school, for platform admins. The counts for all schools come from one
 * set of grouped queries (not the checks once per school), cached for up to 5 minutes.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    if (!canSeeAllSchools(auth.user)) return setupFail(403, "Only platform admins can see every school's setup");
    await connectDB();

    // The same schools as the header's school picker
    const schools = await School.find({}).select("name approvalStatus isActive").sort({ name: 1 }).lean<SchoolLean[]>();
    const ids = schools.map((s) => String(s._id));
    const [setup, lastLogs] = await Promise.all([
      allSchoolsSetup(ids, { refresh: req.nextUrl.searchParams.get("refresh") === "1" }),
      // Newest Logs entry per school; follows the { school, timestamp } index
      ActivityLog.aggregate<{ _id: Types.ObjectId; at: Date }>([
        { $match: { school: { $in: schools.map((s) => s._id) } } },
        { $sort: { school: 1, timestamp: -1 } },
        { $group: { _id: "$school", at: { $first: "$timestamp" } } },
      ]).catch(() => null),
    ]);
    const lastAt = new Map<string, Date>((lastLogs || []).map((l) => [String(l._id), l.at]));

    const rows = schools.map((s) => {
      const id = String(s._id);
      const items = evaluateChecklist(setup.facts.get(id) || {}, setup.levels.get(id) || {}, auth.user.role, { canEdit: false });
      const summary = summarizeChecklist(items);
      const gap = summary.next[0] ? items.find((i) => i.key === summary.next[0]) : null;
      return {
        id,
        name: s.name || "Unnamed school",
        approvalStatus: s.approvalStatus || "pending",
        isActive: s.isActive !== false,
        essential: summary.essential,
        overall: summary.overall,
        unchecked: summary.unchecked,
        setupComplete: summary.setupComplete,
        biggestGap: gap ? { key: gap.key, title: gap.title, todo: gap.todo || gap.progress } : null,
        unfinished: items.filter((i) => i.status === "in-progress" || i.status === "not-started").map((i) => i.key),
        lastActivity: lastAt.get(id) ? new Date(lastAt.get(id)!).toISOString() : null,
      };
    });

    return NextResponse.json({
      success: true,
      checkedAt: new Date(setup.at).toISOString(),
      lastActivityKnown: lastLogs !== null,
      items: SETUP_ITEMS.map((i) => ({ key: i.key, title: i.title, group: i.group })),
      schools: rows,
    });
  } catch (error) {
    return setupError(error);
  }
}
