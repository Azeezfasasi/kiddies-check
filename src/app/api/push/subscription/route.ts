import type { NextRequest } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import PushMessage from "@/app/server/models/PushMessage";
import PushSubscription from "@/app/server/models/PushSubscription";
import { cleanSubscription, deviceLabel } from "@/utils/push";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * POST /api/push/subscription { subscription }: saves this browser for the signed-in person.
 * Called when they turn notifications on, and each time the app opens (the browser may have
 * changed the subscription). One per browser: if someone else signs in on it, it moves to them.
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return auth.response;
  const body = (await req.json().catch(() => ({}))) as { subscription?: unknown; oldEndpoint?: unknown };
  const sub = cleanSubscription(body.subscription);
  if (!sub) return json({ success: false, message: "That isn't a valid push subscription" }, 400);
  const ua = (req.headers.get("user-agent") || "").slice(0, 400);
  const userId = auth.user._id;

  const existing = await PushSubscription.findOne({ endpoint: sub.endpoint }).select("user").lean<{ _id: unknown; user: unknown } | null>();
  if (existing && String(existing.user) !== String(userId)) {
    // Another account used this browser before: anything still waiting for them must not reach this person
    await PushMessage.updateMany({ subscription: existing._id, status: "queued" }, { $set: { status: "cancelled", skipReason: "Someone else signed in on this device" } });
  }
  const saved = await PushSubscription.findOneAndUpdate(
    { endpoint: sub.endpoint },
    { $set: { user: userId, keys: sub.keys, label: deviceLabel(ua), userAgent: ua, lastSeenAt: new Date(), failures: 0 } },
    { upsert: true, new: true }
  ).lean<{ _id: unknown }>();
  // The browser replaced its subscription: forget the old one
  if (typeof body.oldEndpoint === "string" && body.oldEndpoint !== sub.endpoint) {
    await PushSubscription.deleteOne({ endpoint: body.oldEndpoint, user: userId });
  }
  return json({ success: true, id: String(saved._id) });
}

/** DELETE /api/push/subscription { endpoint }: this browser stops getting notifications (logout, or turned off). */
export async function DELETE(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return auth.response;
  const body = (await req.json().catch(() => ({}))) as { endpoint?: unknown };
  if (typeof body.endpoint !== "string" || !body.endpoint) return json({ success: false, message: "Which device?" }, 400);
  const sub = await PushSubscription.findOne({ endpoint: body.endpoint, user: auth.user._id }).select("_id").lean<{ _id: unknown } | null>();
  if (sub) {
    await PushMessage.updateMany({ subscription: sub._id, status: "queued" }, { $set: { status: "cancelled", skipReason: "The device was removed" } });
    await PushSubscription.deleteOne({ _id: sub._id });
  }
  return json({ success: true, removed: !!sub });
}
