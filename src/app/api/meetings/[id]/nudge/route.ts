import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/app/server/db/connect";
import MeetingDay from "@/app/server/models/MeetingDay";
import { fail } from "@/app/server/lib/payroll";
import { runAfterResponse } from "@/app/server/lib/push/fanout";
import { familiesNotBooked, loadDay, meetingAccess, nudgeFamilies } from "@/app/server/lib/meetings";
import { bookingState, NUDGE_GAP_HOURS } from "@/utils/meetings";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/meetings/:id/nudge
 * Reminds parents who haven't booked for a child yet (bell, phone and email), while booking is
 * open. Leaders and learning specialists, once every 12 hours per meeting day.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { id } = await params;
    await connectDB();
    const day = await loadDay(id);
    if (!day) return fail("Meeting day not found", 404);
    const access = await meetingAccess(auth.user, String(day.school), "write");
    if (!access.ok) return fail(access.message, access.status);
    if (!access.manages) return fail("Only school leaders and learning specialists can remind families", 403);
    if (bookingState(day) !== "open") return fail("Families can only be reminded while booking is open", 409);
    const parents = [...(await familiesNotBooked(day)).keys()].length;
    if (!parents) return fail("Every family has booked", 409);

    const since = new Date(Date.now() - NUDGE_GAP_HOURS * 3_600_000);
    const claimed = await MeetingDay.updateOne({ _id: day._id, $or: [{ nudgedAt: null }, { nudgedAt: { $lte: since } }] }, { $set: { nudgedAt: new Date() } });
    if (!claimed.modifiedCount) return fail(`Families were reminded in the last ${NUDGE_GAP_HOURS} hours. Try again later`, 429);
    runAfterResponse("Meeting nudge", () => nudgeFamilies(day));
    return NextResponse.json({ success: true, parents });
  } catch (error) {
    console.error("[Meeting nudge error]", error);
    return fail("Couldn't remind the families", 500);
  }
}
