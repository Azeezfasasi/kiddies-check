import PushMessage from "@/app/server/models/PushMessage";
import PushState from "@/app/server/models/PushState";
import PushSubscription from "@/app/server/models/PushSubscription";
import User from "@/app/server/models/User";
import { buildPayload, type PushKind, type PushPayload } from "@/utils/push";
import { pushConfig, type PushConfig } from "./config";
import { createMockProvider, createWebPushProvider, type PushProvider } from "./provider";

/**
 * Sending phone notifications. Every push is one PushMessage per device (the log), checked again
 * just before it goes: still in time, the account still active, test mode, the device still there.
 */

let providerOverride: PushProvider | null = null;
/** Tests swap in their own push service; nothing else should call this. */
export const setPushProviderForTests = (p: PushProvider | null) => void (providerOverride = p);
let mock: PushProvider | null = null;
export function getPushProvider(cfg: PushConfig = pushConfig()): PushProvider {
  if (providerOverride) return providerOverride;
  if (cfg.provider === "mock") return (mock ||= createMockProvider());
  return createWebPushProvider(cfg);
}

export async function getPushState() {
  return PushState.findOneAndUpdate({ key: "global" }, { $setOnInsert: { key: "global" } }, { upsert: true, new: true });
}

/** Retries after 1, 5 and 30 minutes, then it's marked failed. */
export function pushRetryDelayMs(attempts: number) {
  return [60_000, 5 * 60_000, 30 * 60_000][attempts - 1] ?? null;
}

type UserLean = { _id: unknown; email?: string; isActive?: boolean; accountStatus?: string } | null;

/** Why this person can't get phone notifications right now (null: they can). */
export function blockedFor(user: UserLean, cfg: PushConfig): string | null {
  if (!user || user.isActive === false || user.accountStatus === "deleted" || user.accountStatus === "suspended") return "The account is no longer active";
  if (cfg.mode === "test" && !cfg.testEmails.includes(String(user.email || "").toLowerCase())) return "Test mode: this account isn't on the approved test list (PUSH_TEST_EMAILS)";
  return null;
}

type MessageDoc = InstanceType<typeof PushMessage>;
export type DeliverOutcome = "accepted" | "retrying" | "failed" | "skipped" | "cancelled" | "removed" | "config";

/** Sends one claimed message (status "sending") and records what happened. */
export async function deliver(msg: MessageDoc, cfg: PushConfig, provider: PushProvider, now = new Date()): Promise<{ outcome: DeliverOutcome; message?: string }> {
  const finish = async (set: Record<string, unknown>, outcome: DeliverOutcome, message?: string) => {
    await PushMessage.updateOne({ _id: msg._id }, { $set: set, $unset: { lockedAt: "" } });
    return { outcome, message };
  };
  if (msg.expiresAt && msg.expiresAt <= now) return finish({ status: "skipped", skipReason: "Too late to be useful" }, "skipped", "Too late to be useful");

  const user = await User.findById(msg.user).select("email isActive accountStatus").lean<UserLean>();
  const blocked = blockedFor(user, cfg);
  if (blocked) return finish({ status: "skipped", skipReason: blocked }, "skipped", blocked);

  const sub = msg.subscription ? await PushSubscription.findOne({ _id: msg.subscription, user: msg.user }).lean<{ _id: unknown; endpoint: string; keys: { p256dh: string; auth: string } } | null>() : null;
  if (!sub) return finish({ status: "cancelled", skipReason: "The device was removed" }, "cancelled", "The device was removed");

  const attempts = (msg.attempts || 0) + 1;
  const ttlSeconds = msg.expiresAt ? Math.max(60, Math.floor((msg.expiresAt.getTime() - now.getTime()) / 1000)) : 24 * 3600;
  const payload = buildPayload({ title: msg.payload?.title || "", body: msg.payload?.body || "", url: msg.payload?.url || "/dashboard", kind: msg.kind as PushKind, tag: msg.payload?.tag || msg.kind, id: String(msg.notification || msg._id) });
  const result = await provider({ endpoint: sub.endpoint, keys: sub.keys }, payload, { ttlSeconds, urgency: msg.kind === "absence" ? "high" : "normal" });
  const at = new Date();

  switch (result.outcome) {
    case "accepted":
      await PushSubscription.updateOne({ _id: sub._id }, { $set: { failures: 0 } });
      return finish({ status: "accepted", acceptedAt: at, attempts }, "accepted");
    case "gone":
      // The browser or the person removed it: delete the device, and anything still waiting for it
      await PushSubscription.deleteOne({ _id: sub._id });
      await PushMessage.updateMany({ subscription: sub._id, status: "queued" }, { $set: { status: "cancelled", skipReason: "The device's subscription has expired" } });
      return finish({ status: "removed", attempts, lastError: { statusCode: result.statusCode, message: result.message, at } }, "removed", result.message);
    case "retry": {
      await PushSubscription.updateOne({ _id: sub._id }, { $inc: { failures: 1 } });
      const wait = pushRetryDelayMs(attempts);
      if (wait == null) return finish({ status: "failed", attempts, lastError: { statusCode: result.statusCode, message: result.message, at } }, "failed", result.message);
      return finish({ status: "queued", attempts, nextAttemptAt: new Date(at.getTime() + wait), lastError: { statusCode: result.statusCode, message: result.message, at } }, "retrying", result.message);
    }
    case "config":
      // Not this message's fault: put it back untouched so it goes once the keys are fixed
      return finish({ status: "queued", nextAttemptAt: new Date(at.getTime() + 30 * 60_000), lastError: { statusCode: result.statusCode, message: result.message, at } }, "config", result.message);
    default:
      await PushSubscription.updateOne({ _id: sub._id }, { $inc: { failures: 1 } });
      return finish({ status: "failed", attempts, lastError: { statusCode: result.statusCode, message: result.message, at } }, "failed", result.message);
  }
}

/** Claims a queued message so it's sent once, even if two runs overlap. */
export const claim = (id: unknown) => PushMessage.findOneAndUpdate({ _id: id, status: "queued" }, { $set: { status: "sending", lockedAt: new Date() } }, { new: true });

/**
 * Creates one message per device for a person and sends them now (the queue retries any that fail).
 * A repeated call with the same key sends nothing new.
 */
export async function sendToUser(o: {
  userId: unknown;
  kind: PushKind;
  key: string;
  payload: Pick<PushPayload, "title" | "body" | "url"> & { tag?: string };
  school?: unknown;
  notification?: unknown;
  expiresAt?: Date;
}) {
  const cfg = pushConfig();
  const subs = await PushSubscription.find({ user: o.userId }).select("_id label").lean<{ _id: unknown; label?: string }[]>();
  const results: { device: string; outcome: DeliverOutcome | "duplicate"; message?: string }[] = [];
  if (!subs.length) return { devices: 0, results };
  const state = await getPushState();
  // While the emergency stop is on, alerts wait in the queue (and still expire); a test is just skipped
  const stopped = !!state.emergencyStop;
  const skipNow = stopped && o.kind === "test";
  const provider = getPushProvider(cfg);
  for (const sub of subs) {
    const created = await PushMessage.findOneAndUpdate(
      { dedupeKey: `${o.key}:${String(sub._id)}` },
      {
        $setOnInsert: {
          dedupeKey: `${o.key}:${String(sub._id)}`,
          kind: o.kind,
          user: o.userId,
          school: o.school || null,
          subscription: sub._id,
          deviceLabel: sub.label,
          notification: o.notification,
          payload: { title: o.payload.title, body: o.payload.body, url: o.payload.url, tag: o.payload.tag || o.kind },
          status: skipNow ? "skipped" : "queued",
          skipReason: skipNow ? "Emergency stop is on" : undefined,
          expiresAt: o.expiresAt,
          nextAttemptAt: new Date(),
        },
      },
      { upsert: true, new: true, includeResultMetadata: true }
    );
    if (created.lastErrorObject?.updatedExisting) {
      results.push({ device: sub.label || "Device", outcome: "duplicate" });
      continue;
    }
    if (stopped) {
      results.push({ device: sub.label || "Device", outcome: skipNow ? "skipped" : "retrying", message: "Emergency stop is on" });
      continue;
    }
    const msg = await claim(created.value!._id);
    if (!msg) continue;
    try {
      const r = await deliver(msg, cfg, provider);
      results.push({ device: sub.label || "Device", ...r });
    } catch (error) {
      // Our own error: leave it for the queue to retry
      await PushMessage.updateOne({ _id: msg._id, status: "sending" }, { $set: { status: "queued", nextAttemptAt: new Date(Date.now() + 60_000) }, $unset: { lockedAt: "" } });
      console.error("[Push send]", (error as Error)?.message);
      results.push({ device: sub.label || "Device", outcome: "retrying" });
    }
  }
  return { devices: subs.length, results };
}

/** Removes every device of a person (account switched off or deleted). */
export async function removeAllDevices(userId: unknown) {
  const subs = await PushSubscription.find({ user: userId }).select("_id").lean<{ _id: unknown }[]>();
  if (!subs.length) return 0;
  const ids = subs.map((s) => s._id);
  await PushMessage.updateMany({ subscription: { $in: ids }, status: "queued" }, { $set: { status: "cancelled", skipReason: "The device was removed" } });
  const r = await PushSubscription.deleteMany({ _id: { $in: ids } });
  return r.deletedCount || 0;
}
