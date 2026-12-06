import { type NextRequest, NextResponse } from "next/server";
import SchoolMessage from "@/app/server/models/SchoolMessage";
import { schoolsAllowing } from "@/app/server/lib/schoolFeatures";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { connectDB } from "@/utils/db";
import SchoolMessageRecipient from "@/app/server/models/SchoolMessageRecipient";
import "@/app/server/models/SchoolMessage";
import "@/app/server/models/School";
import "@/app/server/models/User";
import { htmlToText } from "@/app/server/lib/sanitizeMessageHtml";
import { dispatchDueMessages } from "@/app/server/lib/schoolMessaging";
import type { Loose } from "@/types/loose";

export const maxDuration = 60;

// GET /api/messages/inbox — the signed-in user's messages (all schools). ?countOnly=1 for the badge.
export async function GET(req: NextRequest) {
  try {
    const auth = await authenticateRequest(req);
    if ("response" in auth) return auth.response;
    const { user } = auth;

    await connectDB();
    // Scheduled messages go out when they're due; checking here keeps them on time between cron runs
    await dispatchDueMessages(2);

    // Schools where messages are switched off: hide their messages, except notices from KiddiesCheck
    const mySchools = (await SchoolMessageRecipient.distinct("school", { user: user._id })).map(String);
    const open = new Set(await schoolsAllowing(user, mySchools, "messages", "read"));
    const closed = mySchools.filter((s) => !open.has(s));
    const visible: Record<string, unknown> = { user: user._id };
    if (closed.length) {
      const notices = await SchoolMessage.find({ school: { $in: closed }, senderRole: "admin" }).distinct("_id");
      visible.$or = [{ school: { $nin: closed } }, { message: { $in: notices } }];
    }

    const unreadCount = await SchoolMessageRecipient.countDocuments({ ...visible, readAt: null });
    if (req.nextUrl.searchParams.get("countOnly")) {
      return NextResponse.json({ success: true, unreadCount });
    }

    const entries = await SchoolMessageRecipient.find(visible)
      .sort({ createdAt: -1 })
      .limit(100)
      .populate({
        path: "message",
        select: "subject bodyHtml event attachments sender school sentAt createdAt",
        populate: [
          { path: "sender", select: "firstName lastName" },
          { path: "school", select: "name" },
        ],
      })
      .lean();

    const messages = entries
      .filter((e) => e.message)
      .map((e) => {
        const m = e.message as unknown as Loose;
        return {
          _id: String(m._id),
          subject: m.subject,
          preview: htmlToText(m.bodyHtml || "").slice(0, 160),
          senderName: m.sender ? `${m.sender.firstName || ""} ${m.sender.lastName || ""}`.trim() : "School",
          schoolName: m.school?.name || "",
          event: m.event,
          attachmentCount: (m.attachments || []).length,
          sentAt: m.sentAt || e.createdAt,
          readAt: e.readAt,
        };
      });

    return NextResponse.json({ success: true, unreadCount, messages });
  } catch (error) {
    console.error("[Inbox error]", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
