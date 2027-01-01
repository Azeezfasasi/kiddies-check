import type { NextRequest } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { pushConfig } from "@/app/server/lib/push/config";
import { blockedFor } from "@/app/server/lib/push/send";
import { notifyUser } from "@/app/server/lib/notifications/notify";
import PushMessage from "@/app/server/models/PushMessage";
import PushSubscription from "@/app/server/models/PushSubscription";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** POST /api/push/test: "Send me a test" to every device of the signed-in person (once per 30 seconds). */
export async function POST(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return auth.response;
  const user = auth.user as unknown as { _id: unknown; email?: string; isActive?: boolean; accountStatus?: string };
  const cfg = pushConfig();
  // Browsers need the VAPID keys; the phone app (Expo) doesn't
  if (!cfg.ready && cfg.provider !== "mock" && !(await PushSubscription.exists({ user: user._id, type: "app" }))) {
    return json({ success: false, message: "Phone notifications aren't set up on this site yet." }, 503);
  }
  const blocked = blockedFor(user, cfg);
  if (blocked) return json({ success: false, message: blocked.startsWith("Test mode") ? "Notifications are in test mode, and your account isn't on the test list." : blocked }, 403);
  const recent = await PushMessage.exists({ user: user._id, kind: "test", createdAt: { $gt: new Date(Date.now() - 30_000) } });
  if (recent) return json({ success: false, message: "A test was just sent. Please wait half a minute." }, 429);

  if (!(await PushSubscription.exists({ user: user._id }))) return json({ success: false, message: "No devices are set up yet. Turn notifications on first." }, 400);

  // Through the bell like every other notification, so the test shows there too
  const slot = Math.floor(Date.now() / 30_000);
  const n = await notifyUser({
    userId: user._id,
    kind: "test",
    key: `test:${String(user._id)}:${slot}`,
    title: "Test notification",
    body: "Notifications are working on this device.",
    url: "/dashboard/my-profile",
    expiresAt: new Date(Date.now() + 10 * 60_000),
  });
  const r = n.push && "results" in n.push ? n.push : { devices: 0, results: [] };
  if (!r.devices) return json({ success: false, message: "No devices are set up yet. Turn notifications on first." }, 400);
  const accepted = r.results.filter((x) => x.outcome === "accepted").length;
  return json({ success: true, devices: r.devices, accepted, results: r.results });
}
