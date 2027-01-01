import PushMessage from "@/app/server/models/PushMessage";
import PushState from "@/app/server/models/PushState";
import PushSubscription from "@/app/server/models/PushSubscription";
import User from "@/app/server/models/User";
import UserNotification from "@/app/server/models/UserNotification";
import { appBadgeCount, buildPayload, type PushKind, type PushPayload } from "@/utils/push";
import { pushConfig, type PushConfig } from "./config";
import { createExpoProvider, createMockProvider, createRoutingProvider, createWebPushProvider, type PushProvider } from "./provider";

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
  // Browsers through web push (needs the VAPID keys), the phone app through Expo (doesn't)
  return createRoutingProvider(createWebPushProvider(cfg), createExpoProvider());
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

  // Read in the app meanwhile (e.g. held overnight): no need to tell them on the phone
  if (msg.notification && msg.kind !== "test" && (await UserNotification.exists({ _id: msg.notification, readAt: { $ne: null } }))) {
    return finish({ status: "skipped", skipReason: "Already read in the app" }, "skipped", "Already read in the app");
  }

  const sub = msg.subscription
    ? await PushSubscription.findOne({ _id: msg.subscription, user: msg.user }).lean<{ _id: unknown; endpoint: string; keys?: { p256dh: string; auth: string }; type?: string } | null>()
    : null;
  if (!sub) return finish({ status: "cancelled", skipReason: "The device was removed" }, "cancelled", "The device was removed");

  const attempts = (msg.attempts || 0) + 1;
  const ttlSeconds = msg.expiresAt ? Math.max(60, Math.floor((msg.expiresAt.getTime() - now.getTime()) / 1000)) : 24 * 3600;
  // The app icon shows the person's unread bell entries (where the phone supports it)
  const unread = await UserNotification.countDocuments({ user: msg.user, readAt: null });
  const payload = buildPayload({
    title: msg.payload?.title || "",
    body: msg.payload?.body || "",
    url: msg.payload?.url || "/dashboard",
    kind: msg.kind as PushKind,
    tag: msg.payload?.tag || msg.kind,
    id: String(msg.notification || msg._id),
    badge: appBadgeCount(unread),
  });
  const target = sub.type === "app" ? { endpoint: sub.endpoint, type: "app" as const } : { endpoint: sub.endpoint, keys: sub.keys, type: "web" as const };
  const result = await provider(target, payload, { ttlSeconds, urgency: msg.kind === "absence" ? "high" : "normal" });
  const at = new Date();

  switch (result.outcome) {
    case "accepted":
      await PushSubscription.updateOne({ _id: sub._id }, { $set: { failures: 0 } });
      return finish({ status: "accepted", acceptedAt: at, attempts }, "accepted");
    case "gone":
      // The browser, the app or the person removed it: delete the device, and anything still waiting for it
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
  /** Not before then (quiet hours): queued for the queue runner */
  notBefore?: Date;
  /** Queue only; the queue runner sends it (used when many people are told at once) */
  defer?: boolean;
}) {
  const cfg = pushConfig();
  const subs = await PushSubscription.find({ user: o.userId }).select("_id label").lean<{ _id: unknown; label?: string }[]>();
  const results: { device: string; outcome: DeliverOutcome | "duplicate" | "queued"; message?: string }[] = [];
  if (!subs.length) return { devices: 0, results };
  // A newer notification for the same bell entry (e.g. "3 new messages") replaces one still waiting
  if (o.notification) {
    await PushMessage.updateMany(
      { user: o.userId, notification: o.notification, status: "queued" },
      { $set: { status: "skipped", skipReason: "Replaced by a newer notification for the same entry" } }
    );
  }
  const state = await getPushState();
  // While the emergency stop is on, alerts wait in the queue (and still expire); a test is just skipped
  const stopped = !!state.emergencyStop;
  const skipNow = stopped && o.kind === "test";
  const later = !!o.defer || (!!o.notBefore && o.notBefore.getTime() > Date.now());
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
          nextAttemptAt: o.notBefore && o.notBefore.getTime() > Date.now() ? o.notBefore : new Date(),
        },
      },
      { upsert: true, new: true, includeResultMetadata: true }
    );
    if (created.lastErrorObject?.updatedExisting) {
      results.push({ device: sub.label || "Device", outcome: "duplicate" });
      continue;
    }
    if (later && !skipNow) {
      results.push({ device: sub.label || "Device", outcome: "queued", message: o.notBefore ? `Held until ${o.notBefore.toISOString()}` : "Queued" });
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

/**
 * Sends the phone notifications that are due: retries, ones held overnight (quiet hours) and ones
 * queued when many people were told at once. Run by the 5-minute queue runner and after big sends.
 * While the emergency stop is on nothing is sent; anything past its expiry is dropped.
 */
export async function processPushQueue(o: { limit?: number; timeBudgetMs?: number } = {}) {
  const limit = o.limit ?? 100;
  const started = Date.now();
  const now = new Date();
  // A run that died halfway leaves messages "sending": give them back after 5 minutes
  await PushMessage.updateMany({ status: "sending", lockedAt: { $lt: new Date(now.getTime() - 5 * 60_000) } }, { $set: { status: "queued" }, $unset: { lockedAt: "" } });
  const expired = await PushMessage.updateMany({ status: "queued", expiresAt: { $lte: now } }, { $set: { status: "skipped", skipReason: "Too late to be useful" } });
  const state = await getPushState();
  if (state.emergencyStop) return { stopped: true, sent: 0, tried: 0, expired: expired.modifiedCount || 0 };

  const cfg = pushConfig();
  const provider = getPushProvider(cfg);
  const due = await PushMessage.find({ status: "queued", nextAttemptAt: { $lte: now } }).sort({ nextAttemptAt: 1 }).limit(limit).select("_id").lean<{ _id: unknown }[]>();
  const counts: Record<string, number> = {};
  let tried = 0;
  for (const d of due) {
    if (o.timeBudgetMs && Date.now() - started > o.timeBudgetMs) break;
    const msg = await claim(d._id);
    if (!msg) continue;
    tried += 1;
    try {
      const r = await deliver(msg, cfg, provider);
      counts[r.outcome] = (counts[r.outcome] || 0) + 1;
    } catch (error) {
      await PushMessage.updateOne({ _id: msg._id, status: "sending" }, { $set: { status: "queued", nextAttemptAt: new Date(Date.now() + 60_000) }, $unset: { lockedAt: "" } });
      console.error("[Push queue]", (error as Error)?.message);
      counts.error = (counts.error || 0) + 1;
    }
  }
  return { stopped: false, tried, sent: counts.accepted || 0, outcomes: counts, expired: expired.modifiedCount || 0, more: due.length === limit };
}
