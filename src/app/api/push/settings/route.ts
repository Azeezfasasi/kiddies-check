import type { NextRequest } from "next/server";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { pushConfig } from "@/app/server/lib/push/config";
import User from "@/app/server/models/User";
import { alertsForRole } from "@/utils/push";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** GET /api/push/settings: on/off and each alert type the person's role can get. */
export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return auth.response;
  const u = auth.user as unknown as { role?: string; email?: string; push?: { enabled?: boolean; alerts?: Record<string, boolean> } };
  const cfg = pushConfig();
  return json({
    success: true,
    enabled: u.push?.enabled !== false,
    alerts: alertsForRole(u.role).map((a) => ({ key: a.key, label: a.label, help: a.help, on: u.push?.alerts?.[a.key] !== false })),
    ready: cfg.ready,
    testMode: cfg.mode === "test",
    onTestList: cfg.testEmails.includes(String(u.email || "").toLowerCase()),
  });
}

/** PUT /api/push/settings { enabled?, alerts?: { key: boolean } }: only keys for the person's role are kept. */
export async function PUT(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return auth.response;
  const body = (await req.json().catch(() => ({}))) as { enabled?: unknown; alerts?: Record<string, unknown> };
  const set: Record<string, unknown> = {};
  if (typeof body.enabled === "boolean") set["push.enabled"] = body.enabled;
  if (body.alerts && typeof body.alerts === "object") {
    for (const a of alertsForRole((auth.user as unknown as { role?: string }).role)) {
      if (typeof body.alerts[a.key] === "boolean") set[`push.alerts.${a.key}`] = body.alerts[a.key];
    }
  }
  if (!Object.keys(set).length) return json({ success: false, message: "Nothing to change" }, 400);
  await User.updateOne({ _id: auth.user._id }, { $set: set });
  return json({ success: true });
}
