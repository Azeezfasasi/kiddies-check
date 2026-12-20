import { type NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import SchoolMessageRecipient from "@/app/server/models/SchoolMessageRecipient";
import { inboxFilter, sendDueMessagesIfAny } from "@/app/server/lib/inboxFilter";

export const maxDuration = 60;

// GET /api/messages/unread-count — just the number for the menu badge (uses the { user, readAt } index)
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;

    await connectDB();
    await sendDueMessagesIfAny(2);
    // Only unread entries matter here, so only their schools are checked for messaging being off
    const unreadCount = await SchoolMessageRecipient.countDocuments({ ...(await inboxFilter(auth.user, { readAt: null })), readAt: null });
    return NextResponse.json({ success: true, unreadCount });
  } catch (error) {
    console.error("[Unread count error]", error);
    return NextResponse.json({ success: false, message: "Couldn't count unread messages" }, { status: 500 });
  }
}
