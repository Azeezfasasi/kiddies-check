import type { NextRequest } from "next/server";
import { authorizeSchool, isValidId, jsonError } from "@/app/server/lib/billing";
import { checkFeeReminders } from "@/app/server/lib/whatsapp/fees";

const MAX_BILLS = 500;

/**
 * POST /api/whatsapp/fee-reminders { schoolId, billIds: [] }
 * Preview before a bulk send from Billing: how many parents would get a WhatsApp fee reminder,
 * who would be skipped and why, and the estimated cost against this month's limit.
 * Nothing is sent. Same people as the email reminders (billing staff of the school).
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as { schoolId?: string; billIds?: unknown[] };
    const auth = await authorizeSchool(request, body.schoolId as string, { requireRecorder: true });
    if (auth.error) return jsonError(auth.error, auth.status);
    const billIds = [...new Set((body.billIds || []).filter(isValidId))];
    if (billIds.length === 0) return jsonError("Select at least one student", 400);
    if (billIds.length > MAX_BILLS) return jsonError(`You can remind at most ${MAX_BILLS} students at once`, 400);

    const check = await checkFeeReminders(body.schoolId as string, billIds);
    const preview = { ...check, planned: undefined }; // the plan holds phone numbers: never sent to the page
    return Response.json({ success: true, preview });
  } catch (error) {
    console.error("[WhatsApp fee reminder preview]", (error as Error)?.message);
    return jsonError("The WhatsApp preview couldn't be loaded", 500);
  }
}
