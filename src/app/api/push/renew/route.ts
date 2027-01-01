import type { NextRequest } from "next/server";
import { connectDB } from "@/utils/db";
import PushSubscription from "@/app/server/models/PushSubscription";
import { cleanSubscription } from "@/utils/push";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * POST /api/push/renew { oldEndpoint, subscription }: the service worker reports that the browser
 * replaced a subscription (it has no login of its own). Only a device we already know can be
 * renewed, and it stays with the same person: the old endpoint is a long secret address that only
 * that browser and our server know.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { oldEndpoint?: unknown; subscription?: unknown };
  const sub = cleanSubscription(body.subscription);
  if (!sub || typeof body.oldEndpoint !== "string" || !body.oldEndpoint) return json({ success: false }, 400);
  await connectDB();
  // Browsers only: the phone app saves its token itself, signed in
  const old = await PushSubscription.findOne({ endpoint: body.oldEndpoint, type: { $ne: "app" } }).select("user label userAgent").lean<{ _id: unknown; user: unknown; label?: string; userAgent?: string } | null>();
  if (!old) return json({ success: false }, 404);
  const taken = await PushSubscription.findOne({ endpoint: sub.endpoint }).select("user").lean<{ user: unknown } | null>();
  if (taken && String(taken.user) !== String(old.user)) return json({ success: false }, 409);
  await PushSubscription.deleteOne({ _id: old._id });
  await PushSubscription.findOneAndUpdate(
    { endpoint: sub.endpoint },
    { $set: { user: old.user, keys: sub.keys, label: old.label, userAgent: old.userAgent, lastSeenAt: new Date(), failures: 0 } },
    { upsert: true }
  );
  return json({ success: true });
}
