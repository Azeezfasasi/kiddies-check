import type { NextRequest } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import PushSubscription from "@/app/server/models/PushSubscription";

/** GET /api/push/devices?endpoint=…: the signed-in person's devices; "current" marks this browser; "app" the phone app. */
export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return auth.response;
  const here = req.nextUrl.searchParams.get("endpoint") || "";
  const subs = await PushSubscription.find({ user: auth.user._id })
    .sort({ lastSeenAt: -1 })
    .select("label endpoint lastSeenAt createdAt type")
    .lean<{ _id: unknown; label?: string; endpoint: string; lastSeenAt?: Date; createdAt?: Date; type?: string }[]>();
  // The endpoint itself is never sent back: it works like a password for that device
  const devices = subs.map((s) => ({ id: String(s._id), label: s.label || "Device", lastSeenAt: s.lastSeenAt, addedAt: s.createdAt, current: !!here && s.endpoint === here, app: s.type === "app" }));
  return Response.json({ success: true, devices }, { headers: { "Cache-Control": "no-store" } });
}
