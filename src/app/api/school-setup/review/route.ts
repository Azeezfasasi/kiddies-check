import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { withAudit } from "@/app/server/lib/audit";
import { markActivityLogged } from "@/app/server/lib/auditContext";
import { connectDB } from "@/utils/db";
import ActivityLog from "@/app/server/models/ActivityLog";
import SchoolSetupState from "@/app/server/models/SchoolSetupState";
import { clearSetupCache } from "@/app/server/lib/setupChecklist";
import { featureGate } from "@/app/server/lib/schoolFeatures";
import { setupAccess, setupError, setupFail } from "@/app/server/lib/setupAccess";
import { setupItem } from "@/utils/setupChecklist";

/**
 * POST /api/school-setup/review { schoolId, key }
 * "Mark as reviewed" for a settings item (report card settings, staff sign-in rules), with who and when.
 */
async function postHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const body = await req.json().catch(() => ({}));
    const { schoolId, key } = body as { schoolId?: string; key?: string };
    await connectDB();
    const access = await setupAccess(auth.user, schoolId);
    if (!access.ok) return setupFail(access.status, access.message);

    const item = key ? setupItem(key) : undefined;
    if (!item?.reviewable) return setupFail(400, "Only settings items can be marked as reviewed");
    if (!access.canEdit || !(auth.user.role === "admin" || item.fixRoles.includes(auth.user.role))) return setupFail(403, "You can't mark this as reviewed");
    if (item.feature) {
      const locked = await featureGate(auth.user, schoolId, item.feature, "write");
      if (locked) return locked;
    }

    const at = new Date();
    await SchoolSetupState.updateOne({ school: schoolId }, { $set: { [`reviews.${item.key}`]: { by: auth.user._id, at } }, $setOnInsert: { school: schoolId } }, { upsert: true });
    clearSetupCache(schoolId);

    await ActivityLog.create({
      user: auth.user._id,
      email: auth.user.email,
      firstName: auth.user.firstName,
      lastName: auth.user.lastName,
      userRole: auth.user.role,
      school: schoolId,
      action: "update",
      entityType: "school-setup",
      entityId: String(schoolId),
      entityName: item.title,
      description: `Marked "${item.title}" as reviewed in the setup checklist`,
      changes: { before: null, after: { reviewed: item.key, at } },
    });
    markActivityLogged();
    return NextResponse.json({ success: true, reviewedAt: at.toISOString() });
  } catch (error) {
    return setupError(error);
  }
}

export const POST = withAudit(postHandler);
