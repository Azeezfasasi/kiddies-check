import type { NextRequest } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { markRead } from "@/app/server/lib/notifications/notify";
import { cleanIds } from "@/utils/notifications";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** POST /api/notifications/read { ids: [...] } or { all: true }: only the person's own entries change. */
export async function POST(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return auth.response;
  const userId = (auth.user as unknown as { _id: unknown })._id;
  const body = (await req.json().catch(() => null)) as { ids?: unknown; all?: unknown } | null;
  if (body?.all === true) return json({ success: true, unread: await markRead(userId, "all") });
  const ids = cleanIds(body?.ids);
  if (!ids.length) return json({ success: false, message: "Nothing to mark as read." }, 400);
  return json({ success: true, unread: await markRead(userId, ids) });
}
