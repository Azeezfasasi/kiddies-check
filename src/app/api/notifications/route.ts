import type { NextRequest } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import UserNotification from "@/app/server/models/UserNotification";
import { bellItem, cleanBefore, NOTIFICATION_PAGE_SIZE } from "@/utils/notifications";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * GET /api/notifications: the signed-in person's bell, newest first, and how many are unread.
 * ?before=<date> for older ones. ?count=1 for just the unread count (the header checks it often).
 */
export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return auth.response;
  const userId = (auth.user as unknown as { _id: unknown })._id;
  const params = req.nextUrl.searchParams;
  const unread = await UserNotification.countDocuments({ user: userId, readAt: null });
  if (params.get("count") === "1") return json({ success: true, unread });

  const before = cleanBefore(params.get("before"));
  const docs = await UserNotification.find({ user: userId, ...(before ? { lastAt: { $lt: before } } : {}) })
    .sort({ lastAt: -1, _id: -1 })
    .limit(NOTIFICATION_PAGE_SIZE + 1)
    .select("kind title body url count readAt lastAt createdAt")
    .lean();
  return json({
    success: true,
    unread,
    items: docs.slice(0, NOTIFICATION_PAGE_SIZE).map(bellItem),
    hasMore: docs.length > NOTIFICATION_PAGE_SIZE,
  });
}
