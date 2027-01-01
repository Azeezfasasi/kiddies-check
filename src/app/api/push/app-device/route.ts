import type { NextRequest } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import PushMessage from "@/app/server/models/PushMessage";
import PushSubscription from "@/app/server/models/PushSubscription";
import { connectDB } from "@/utils/db";
import { appDeviceLabel, cleanExpoToken, cleanPlatform } from "@/utils/push";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * POST /api/push/app-device { token, platform, oldToken? }: saves the KiddiesCheck phone app on this
 * phone for the signed-in person. Called when they allow notifications, and each time the app opens.
 * One per phone: if someone else signs in on it, it moves to them. The same alert settings, quiet
 * hours, test mode and emergency stop apply as for browsers.
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return auth.response;
  const body = (await req.json().catch(() => ({}))) as { token?: unknown; platform?: unknown; oldToken?: unknown };
  const token = cleanExpoToken(body.token);
  if (!token) return json({ success: false, message: "That isn't a valid app push token" }, 400);
  const platform = cleanPlatform(body.platform);
  if (!platform) return json({ success: false, message: "Which kind of phone? (android or ios)" }, 400);
  const userId = auth.user._id;
  const ua = (req.headers.get("user-agent") || "").slice(0, 400);

  const existing = await PushSubscription.findOne({ endpoint: token }).select("user").lean<{ _id: unknown; user: unknown } | null>();
  if (existing && String(existing.user) !== String(userId)) {
    // Another account used this phone before: anything still waiting for them must not reach this person
    await PushMessage.updateMany({ subscription: existing._id, status: "queued" }, { $set: { status: "cancelled", skipReason: "Someone else signed in on this device" } });
  }
  const saved = await PushSubscription.findOneAndUpdate(
    { endpoint: token },
    { $set: { user: userId, type: "app", platform, label: appDeviceLabel(platform), userAgent: ua, lastSeenAt: new Date(), failures: 0 }, $unset: { keys: "" } },
    { upsert: true, new: true }
  ).lean<{ _id: unknown }>();
  // Expo gave the app a new token: forget the old one (only if it was this person's app)
  const old = cleanExpoToken(body.oldToken);
  if (old && old !== token) {
    const prev = await PushSubscription.findOne({ endpoint: old, user: userId, type: "app" }).select("_id").lean<{ _id: unknown } | null>();
    if (prev) {
      await PushMessage.updateMany({ subscription: prev._id, status: "queued" }, { $set: { status: "cancelled", skipReason: "The device was removed" } });
      await PushSubscription.deleteOne({ _id: prev._id });
    }
  }
  return json({ success: true, id: String(saved._id) });
}

/**
 * DELETE /api/push/app-device { token }: this phone stops getting notifications (signing out, or
 * turned off in the app). Works without a valid sign-in, so a phone whose sign-in has already run
 * out can still stop getting the last person's notifications: the token is a long secret that only
 * that phone and our server know (like /api/push/renew for browsers), and it can only remove.
 */
export async function DELETE(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { token?: unknown };
  const token = cleanExpoToken(body.token);
  if (!token) return json({ success: false, message: "That isn't a valid app push token" }, 400);
  await connectDB();
  const sub = await PushSubscription.findOne({ endpoint: token, type: "app" }).select("_id").lean<{ _id: unknown } | null>();
  if (sub) {
    await PushMessage.updateMany({ subscription: sub._id, status: "queued" }, { $set: { status: "cancelled", skipReason: "The device was removed" } });
    await PushSubscription.deleteOne({ _id: sub._id });
  }
  return json({ success: true, removed: !!sub });
}
