import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import SchoolMessageRecipient from "@/app/server/models/SchoolMessageRecipient";
import { inboxFilter, sendDueMessagesIfAny } from "@/app/server/lib/inboxFilter";
import { requestTimer } from "@/app/server/lib/dbTiming";

export const maxDuration = 60;

// Set KC_TIMING_LOGS=1 in Vercel's environment variables to log, per request, one
// "[unread-count timing]" line: each step's wall and CPU time, how much of it was MongoDB commands
// versus waiting for a connection, and the pool's state (see lib/dbTiming). Remove the variable to stop.

// GET /api/messages/unread-count — just the number for the menu badge (uses the { user, readAt } index)
export async function GET(req: NextRequest) {
  const t = requestTimer();
  return t.run(async () => {
    try {
      await connectDB();
      t.mark("dbConnect");
      const auth = await authenticateRequest(req);
      t.mark("authAndUserLookup");
      if ("response" in auth) return auth.response;

      const scheduled = await sendDueMessagesIfAny(2);
      t.mark("scheduledDueCheck");
      // Only unread entries matter here, so only their schools are checked for messaging being off
      const filter = await inboxFilter(auth.user, { readAt: null });
      t.mark("inboxFilter");
      const unreadCount = await SchoolMessageRecipient.countDocuments({ ...filter, readAt: null });
      t.mark("count");
      t.log("unread-count", { unreadCount, scheduled });
      return NextResponse.json({ success: true, unreadCount });
    } catch (error) {
      console.error("[Unread count error]", error);
      return NextResponse.json({ success: false, message: "Couldn't count unread messages" }, { status: 500 });
    }
  });
}
