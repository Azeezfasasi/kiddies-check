import type { NextRequest } from "next/server";
import { Types } from "mongoose";
import { withAudit } from "@/app/server/lib/audit";
import { verifiedUserId } from "@/app/server/lib/requireAccess";
import { canUseAcademics } from "@/app/server/lib/schoolAccess";
import { featureGateFor } from "@/app/server/lib/schoolFeatures";
import { findParentMatches, linkParentMatches } from "@/app/server/lib/parentLinking";
import User from "@/app/server/models/User";
import { connectDB } from "@/utils/db";
import { withFeature } from "@/utils/roles";

// The same people who can open the Parents page
const ROLES = withFeature(["admin", "school-leader", "learning-specialist"], "school-manager");

async function access(req: NextRequest, schoolId: string) {
  const userId = await verifiedUserId(req);
  if (!userId || !Types.ObjectId.isValid(schoolId)) return { response: Response.json({ error: "User and school information required" }, { status: 401 }) };
  await connectDB();
  const user = await User.findById(userId);
  if (!user || !ROLES.includes(user.role) || !(await canUseAcademics(user, schoolId, req.method === "GET" ? "view" : "edit"))) {
    return { response: Response.json({ error: "Access denied" }, { status: 403 }) };
  }
  const locked = await featureGateFor(req, user, schoolId, "parent-list");
  if (locked) return { response: locked };
  return { user };
}

/**
 * GET /api/school/parent-matches?schoolId=
 * Students with no parent whose parent / guardian email matches a parent account.
 */
export async function GET(req: NextRequest) {
  try {
    const schoolId = req.nextUrl.searchParams.get("schoolId") || "";
    const auth = await access(req, schoolId);
    if ("response" in auth) return auth.response;
    return Response.json(await findParentMatches(schoolId), { status: 200 });
  } catch (error) {
    console.error("[Parent Matches Error]", error);
    return Response.json({ error: error instanceof Error ? error.message : "Failed to find matches" }, { status: 500 });
  }
}

/** POST { schoolId, studentIds }: links the chosen matches. */
async function postHandler(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const schoolId = String(body?.schoolId || "");
    const studentIds = Array.isArray(body?.studentIds) ? body.studentIds.map(String).filter((id: string) => Types.ObjectId.isValid(id)).slice(0, 2000) : [];
    const auth = await access(req, schoolId);
    if ("response" in auth) return auth.response;
    if (!studentIds.length) return Response.json({ error: "Choose at least one child to link" }, { status: 400 });
    const result = await linkParentMatches(schoolId, studentIds, auth.user);
    return Response.json(result, { status: 200 });
  } catch (error) {
    console.error("[Link Parent Matches Error]", error);
    return Response.json({ error: error instanceof Error ? error.message : "Failed to link parents" }, { status: 500 });
  }
}

export const POST = withAudit(postHandler);
