import { withAudit } from "@/app/server/lib/audit";
import type { NextRequest } from "next/server";
/**
 * /api/billing/reminders
 * Email outstanding-balance reminders to parents/guardians.
 */

import StudentBill from "@/app/server/models/StudentBill";
import { REMINDER_COOLDOWN_HOURS, sendReminderEmails } from "@/app/server/lib/billingEmails";
import { authorizeSchool, isValidId, jsonError } from "@/app/server/lib/billing";
import { after } from "next/server";
import { markActivityLogged } from "@/app/server/lib/auditContext";
import ActivityLog from "@/app/server/models/ActivityLog";
import { queueFeeReminders } from "@/app/server/lib/whatsapp/fees";
import { processQueue } from "@/app/server/lib/whatsapp/queue";
import { estimateLabel } from "@/utils/whatsappDelivery";
import { notifyFeeBillsFromBilling } from "@/app/server/lib/push/feeAlerts";
import { runAfterResponse } from "@/app/server/lib/push/fanout";

const MAX_REMINDERS = 500;

/**
 * POST /api/billing/reminders
 * { schoolId, billIds: [], message?, whatsapp? }
 * With whatsapp: true, parents who agreed to WhatsApp alerts also get a WhatsApp reminder (the
 * page shows a preview of who and the estimated cost first: /api/whatsapp/fee-reminders).
 * Bills that are paid/waived, were reminded in the last 12 hours, or have no
 * parent/guardian email are skipped and counted in the response.
 */
async function postHandler(request: NextRequest) {
  try {
    const body = await request.json();
    const auth = await authorizeSchool(request, body.schoolId, { requireRecorder: true });
    if (auth.error) return jsonError(auth.error, auth.status);

    const billIds = [...new Set((body.billIds || []).filter(isValidId))];
    if (billIds.length === 0) return jsonError("Select at least one student", 400);
    if (billIds.length > MAX_REMINDERS) return jsonError(`You can remind at most ${MAX_REMINDERS} students at once`, 400);

    const message = (body.message || "").toString().trim().slice(0, 1000);
    const bills = await StudentBill.find({ _id: { $in: billIds }, school: body.schoolId })
      .select("-activity -payments")
      .lean();

    const summary = await sendReminderEmails(bills, { message, userId: auth.user._id });
    // Parents are also told under their bell / on their phone (no amount; WhatsApp not needed)
    runAfterResponse("Push fee reminders", () => notifyFeeBillsFromBilling(body.schoolId, billIds));

    const parts = [`${summary.sent} reminder(s) emailed`];
    if (summary.noEmail) parts.push(`${summary.noEmail} without a parent email`);
    if (summary.recent) parts.push(`${summary.recent} already reminded in the last ${REMINDER_COOLDOWN_HOURS} hours`);
    if (summary.notOwing) parts.push(`${summary.notOwing} not owing`);
    if (summary.failed) parts.push(`${summary.failed} failed to send`);

    let whatsapp = null;
    if (body.whatsapp === true) {
      const user = auth.user;
      whatsapp = await queueFeeReminders(body.schoolId, billIds, user._id);
      const skippedTotal = Object.values(whatsapp.skipped).reduce((a: number, b: number) => a + b, 0);
      const waText = whatsapp.blocked
        ? `WhatsApp not sent: ${whatsapp.blocked}`
        : `WhatsApp: ${whatsapp.queued} message(s) going out${skippedTotal ? `, ${skippedTotal} skipped` : ""}${whatsapp.overLimit ? `, ${whatsapp.overLimit} over the monthly limit (email only)` : ""}`;
      await ActivityLog.create({
        user: user._id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        userRole: user.role,
        school: body.schoolId,
        action: "send",
        entityType: "fee-reminders",
        entityName: `${billIds.length} bill(s)`,
        description: `Sent fee reminders: ${parts.join(", ")}. ${waText}. Estimated WhatsApp cost ${estimateLabel(whatsapp.estimatedCost)}.`,
      });
      markActivityLogged();
      parts.push(waText);
      // Send now rather than waiting for the next scheduled run
      if (whatsapp.queued) after(() => processQueue({ limit: 40, timeBudgetMs: 25_000 }).catch((e) => console.error("[WhatsApp fee reminders send]", e?.message)));
    }

    return Response.json({
      success: true,
      message: parts.join(", ") + ".",
      ...summary,
      whatsapp,
    });
  } catch (error) {
    console.error("Error sending fee reminders:", error);
    return jsonError("Failed to send reminders", 500);
  }
}

export const POST = withAudit(postHandler);
