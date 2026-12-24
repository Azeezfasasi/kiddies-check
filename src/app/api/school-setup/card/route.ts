import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import SchoolSetupState from "@/app/server/models/SchoolSetupState";
import { setupAccess, setupError, setupFail } from "@/app/server/lib/setupAccess";

const HIDE_DAYS = 7;

/**
 * POST /api/school-setup/card { schoolId, hide }
 * Hides the dashboard setup card for this user for 7 days (hide: false shows it again).
 * The full checklist page stays available.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { schoolId, hide } = (await req.json().catch(() => ({}))) as { schoolId?: string; hide?: boolean };
    await connectDB();
    const access = await setupAccess(auth.user, schoolId);
    if (!access.ok) return setupFail(access.status, access.message);

    await SchoolSetupState.updateOne({ school: schoolId }, { $pull: { cardHidden: { user: auth.user._id } }, $setOnInsert: { school: schoolId } }, { upsert: true });
    let until: Date | null = null;
    if (hide !== false) {
      until = new Date(Date.now() + HIDE_DAYS * 864e5);
      await SchoolSetupState.updateOne({ school: schoolId }, { $push: { cardHidden: { user: auth.user._id, until } } });
    }
    return NextResponse.json({ success: true, cardHiddenUntil: until ? until.toISOString() : null });
  } catch (error) {
    return setupError(error);
  }
}
