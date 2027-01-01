import { type NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/app/server/lib/requireAccess";
import { withAudit } from "@/app/server/lib/audit";
import { markActivityLogged } from "@/app/server/lib/auditContext";
import ActivityLog from "@/app/server/models/ActivityLog";
import PushMessage from "@/app/server/models/PushMessage";
import PushState from "@/app/server/models/PushState";
import PushSubscription from "@/app/server/models/PushSubscription";
import School from "@/app/server/models/School";
import { pushConfig } from "@/app/server/lib/push/config";
import { getPushState } from "@/app/server/lib/push/send";
import { runPushQueue } from "@/app/server/lib/push/run";
import { schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { maskEmail } from "@/utils/push";

/**
 * The platform page for phone notifications (admins only).
 *
 *   GET   set-up (never the private key itself), the emergency stop, the queue's last run, devices,
 *         and what happened to notifications: "Accepted" means the push service took it, never
 *         that the phone showed it (browsers don't report that)
 *   POST  { action: "emergency-stop", on }  stops (or restarts) all phone notifications; recorded in Logs
 *         { action: "run" }                  runs the queue now (what the scheduled runner does)
 */

const fail = (message: string, status: number) => NextResponse.json({ success: false, message }, { status, headers: { "Cache-Control": "no-store" } });
const DAY = 86_400_000;

async function adminOnly(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if ("response" in auth) return { response: auth.response };
  if (auth.user.role !== "admin") return { response: fail("Only platform admins can manage push notifications", 403) };
  return { user: auth.user };
}

/** Counts by status since a moment. */
async function statusCounts(since: Date) {
  const rows = await PushMessage.aggregate<{ _id: string; n: number }>([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]);
  return Object.fromEntries(rows.map((r) => [r._id, r.n])) as Record<string, number>;
}

/** Last 7 days by alert type: accepted / failed / removed / skipped. */
async function byKind(since: Date) {
  const rows = await PushMessage.aggregate<{ _id: { kind: string; status: string }; n: number }>([
    { $match: { createdAt: { $gte: since } } },
    { $group: { _id: { kind: "$kind", status: "$status" }, n: { $sum: 1 } } },
  ]);
  const out = new Map<string, Record<string, number>>();
  for (const r of rows) out.set(r._id.kind, { ...(out.get(r._id.kind) || {}), [r._id.status]: r.n });
  return [...out.entries()].sort((a, b) => (b[1].accepted || 0) - (a[1].accepted || 0)).map(([kind, counts]) => ({ kind, ...counts }));
}

/** Last 30 days by school, with each school's "Push notifications" setting. */
async function bySchool(since: Date) {
  const rows = await PushMessage.aggregate<{ _id: { school: mongoose.Types.ObjectId; status: string }; n: number }>([
    { $match: { createdAt: { $gte: since }, school: { $ne: null } } },
    { $group: { _id: { school: "$school", status: "$status" }, n: { $sum: 1 } } },
  ]);
  const counts = new Map<string, Record<string, number>>();
  for (const r of rows) counts.set(String(r._id.school), { ...(counts.get(String(r._id.school)) || {}), [r._id.status]: r.n });
  const ids = [...counts.keys()];
  const schools = await School.find({ _id: { $in: ids } }).select("name").lean<{ _id: unknown; name?: string }[]>();
  const nameOf = new Map(schools.map((s) => [String(s._id), s.name || "Unnamed school"]));
  const top = ids.sort((a, b) => (counts.get(b)?.accepted || 0) - (counts.get(a)?.accepted || 0)).slice(0, 30);
  const list = [];
  for (const id of top) list.push({ schoolId: id, name: nameOf.get(id) || "Unknown school", level: (await schoolFeatureLevels(id))["push-notifications"] || "on", ...counts.get(id) });
  return list;
}

/** Devices: how many, who has them, what they are. */
async function devices() {
  const recent = new Date(Date.now() - 30 * DAY);
  const [total, app, seen30, people, byLabel, byRole] = await Promise.all([
    PushSubscription.estimatedDocumentCount(),
    PushSubscription.countDocuments({ type: "app" }),
    PushSubscription.countDocuments({ lastSeenAt: { $gte: recent } }),
    PushSubscription.distinct("user").then((u) => u.length),
    PushSubscription.aggregate<{ _id: string; n: number }>([{ $group: { _id: "$label", n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 12 }]),
    PushSubscription.aggregate<{ _id: string | null; n: number }>([
      { $lookup: { from: "users", localField: "user", foreignField: "_id", as: "u", pipeline: [{ $project: { role: 1 } }] } },
      { $group: { _id: { $first: "$u.role" }, n: { $sum: 1 } } },
      { $sort: { n: -1 } },
    ]),
  ]);
  return {
    total,
    app,
    seen30,
    people,
    byLabel: byLabel.map((r) => ({ label: r._id || "Device", n: r.n })),
    byRole: byRole.map((r) => ({ role: r._id || "unknown", n: r.n })),
  };
}

/** Recent notifications that failed or whose device was removed (gone), newest first. */
async function recentProblems() {
  const list = await PushMessage.find({ status: { $in: ["failed", "removed"] }, updatedAt: { $gte: new Date(Date.now() - 14 * DAY) } })
    .sort({ updatedAt: -1 })
    .limit(25)
    .select("kind status deviceLabel lastError user school updatedAt")
    .populate("user", "email role")
    .populate("school", "name")
    .lean<{ _id: unknown; kind: string; status: string; deviceLabel?: string; lastError?: { statusCode?: number; message?: string }; user?: { email?: string; role?: string } | null; school?: { name?: string } | null; updatedAt: Date }[]>();
  return list.map((m) => ({
    id: String(m._id),
    kind: m.kind,
    status: m.status,
    device: m.deviceLabel || "Device",
    person: m.user ? `${maskEmail(m.user.email)} (${m.user.role || "?"})` : "Removed account",
    school: m.school?.name || "—",
    code: m.lastError?.statusCode ?? null,
    error: (m.lastError?.message || "").slice(0, 200),
    at: m.updatedAt,
  }));
}

/** GET /api/push/admin */
export async function GET(req: NextRequest) {
  try {
    const a = await adminOnly(req);
    if ("response" in a) return a.response;
    const cfg = pushConfig();
    const now = Date.now();
    const [state, day, week, month, kinds, schools, devs, problems, waiting] = await Promise.all([
      getPushState(),
      statusCounts(new Date(now - DAY)),
      statusCounts(new Date(now - 7 * DAY)),
      statusCounts(new Date(now - 30 * DAY)),
      byKind(new Date(now - 7 * DAY)),
      bySchool(new Date(now - 30 * DAY)),
      devices(),
      recentProblems(),
      PushMessage.countDocuments({ status: "queued" }),
    ]);
    return NextResponse.json(
      {
        success: true,
        config: {
          ready: cfg.ready,
          hasPublicKey: !!cfg.publicKey,
          hasPrivateKey: cfg.hasPrivateKey,
          hasExpoAccessToken: cfg.hasExpoAccessToken,
          subject: cfg.subject,
          mode: cfg.mode,
          liveRequestedOutsideProduction: cfg.liveRequestedOutsideProduction,
          testEmails: cfg.testEmails.map(maskEmail),
          provider: cfg.provider,
          hasCronSecret: !!process.env.CRON_SECRET,
        },
        state: {
          emergencyStop: !!state.emergencyStop,
          emergencyStopAt: state.emergencyStopAt || null,
          lastRunAt: state.lastRunAt || null,
          lastRun: state.lastRun || null,
          waiting,
        },
        counts: { day, week, month },
        kinds,
        schools,
        devices: devs,
        problems,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[Push admin GET]", (error as Error)?.message);
    return fail("The push notification status couldn't be loaded", 500);
  }
}

async function postHandler(req: NextRequest) {
  try {
    const a = await adminOnly(req);
    if ("response" in a) return a.response;
    const user = a.user;
    const body = (await req.json().catch(() => ({}))) as { action?: string; on?: unknown };

    if (body.action === "emergency-stop") {
      if (typeof body.on !== "boolean") return fail("Say whether to stop or restart sending", 400);
      await PushState.updateOne(
        { key: "global" },
        body.on ? { $set: { emergencyStop: true, emergencyStopBy: user._id, emergencyStopAt: new Date() } } : { $set: { emergencyStop: false }, $unset: { emergencyStopBy: "", emergencyStopAt: "" } },
        { upsert: true }
      );
      await ActivityLog.create({
        user: user._id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        userRole: user.role,
        action: "update",
        entityType: "push-emergency-stop",
        entityId: "global",
        entityName: "Push notifications",
        description: body.on
          ? "Turned on the push notification emergency stop: no phone notifications are sent (the bell still works)"
          : "Turned off the push notification emergency stop: phone notifications resumed",
      });
      markActivityLogged();
      return NextResponse.json({ success: true, emergencyStop: body.on });
    }

    if (body.action === "run") {
      const recent = await PushState.findOne({ key: "global", lastRunAt: { $gte: new Date(Date.now() - 15_000) } }).select("_id").lean();
      if (recent) return fail("The queue ran a few seconds ago. Please wait a moment.", 429);
      const run = await runPushQueue({ timeBudgetMs: 20_000 });
      return NextResponse.json({ success: true, run });
    }

    return fail("Unknown action", 400);
  } catch (error) {
    console.error("[Push admin POST]", (error as Error)?.message);
    return fail("That didn't work. Please try again.", 500);
  }
}

export const POST = withAudit(postHandler);
