import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { withAudit } from "@/app/server/lib/audit";
import { markActivityLogged } from "@/app/server/lib/auditContext";
import { connectDB } from "@/utils/db";
import ActivityLog from "@/app/server/models/ActivityLog";
import { clearSetupCache } from "@/app/server/lib/setupChecklist";
import { featureGate } from "@/app/server/lib/schoolFeatures";
import { setupAccess, setupError, setupFail } from "@/app/server/lib/setupAccess";
import { planResend, resendInvitations, skipSummary, RESEND_GAP_DAYS, RESEND_MAX, type InviteRole } from "@/app/server/lib/setupQuickFixes";
import { setupItem } from "@/utils/setupChecklist";

/**
 * POST /api/school-setup/resend { schoolId, role: "teacher" | "parent", memberIds: string[] | "all", preview?: true }
 * Sends invitation reminders that a person asked for. preview: true only counts who would get one,
 * for the confirmation step, and sends nothing.
 */
async function postHandler(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const body = await req.json().catch(() => ({}));
    const { schoolId, role, memberIds, preview } = body as { schoolId?: string; role?: string; memberIds?: unknown; preview?: boolean };
    await connectDB();
    const access = await setupAccess(auth.user, schoolId);
    if (!access.ok) return setupFail(access.status, access.message);

    if (role !== "teacher" && role !== "parent") return setupFail(400, "Choose teachers or parents");
    const ids = memberIds === "all" ? "all" : Array.isArray(memberIds) ? memberIds.map(String).slice(0, 1000) : null;
    if (!ids || (ids !== "all" && !ids.length)) return setupFail(400, "Choose who to send a reminder to");

    const item = setupItem(role === "teacher" ? "teacher-invites" : "parent-invites")!;
    if (!access.canEdit || !(auth.user.role === "admin" || item.fixRoles.includes(auth.user.role))) return setupFail(403, "You can't send invitation reminders");
    const locked = await featureGate(auth.user, schoolId, "invite-members", "write");
    if (locked) return locked;

    if (preview) {
      const plan = await planResend(schoolId!, role as InviteRole, ids);
      markActivityLogged(); // only counting: nothing to record in Logs
      return NextResponse.json({
        success: true,
        willSend: plan.toSend.length,
        skipped: skipSummary(plan.skipped),
        gapDays: RESEND_GAP_DAYS,
        max: RESEND_MAX,
      });
    }

    const result = await resendInvitations(schoolId!, role as InviteRole, ids);
    if (result.sent.length) clearSetupCache(schoolId);

    const who = role === "teacher" ? "teacher" : "parent";
    await ActivityLog.create({
      user: auth.user._id,
      email: auth.user.email,
      firstName: auth.user.firstName,
      lastName: auth.user.lastName,
      userRole: auth.user.role,
      school: schoolId,
      action: "send",
      entityType: "school-setup",
      entityId: String(schoolId),
      entityName: item.title,
      description: `Resent ${result.sent.length} ${who} invitation${result.sent.length === 1 ? "" : "s"} from the setup checklist (${result.skipped.length} skipped, ${result.failed.length} failed)`,
      changes: {
        before: null,
        after: { sent: result.sent.map((p) => p.name), skipped: result.skipped.length, failed: result.failed.map((p) => p.name) },
      },
      status: result.failed.length && !result.sent.length ? "failed" : "success",
    });
    markActivityLogged();

    return NextResponse.json({
      success: true,
      sent: result.sent.length,
      skipped: result.skipped.length,
      failed: result.failed.length,
      skippedReasons: skipSummary(result.skipped),
      failures: result.failed.map((f) => ({ name: f.name, reason: f.reason })),
    });
  } catch (error) {
    return setupError(error);
  }
}

export const POST = withAudit(postHandler);
