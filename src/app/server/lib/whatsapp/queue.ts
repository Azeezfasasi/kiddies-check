import mongoose from "mongoose";
import { connectDB } from "@/utils/db";
import User from "@/app/server/models/User";
import WhatsAppMessage from "@/app/server/models/WhatsAppMessage";
import WhatsAppSettings from "@/app/server/models/WhatsAppSettings";
import WhatsAppState from "@/app/server/models/WhatsAppState";
import WhatsAppTemplate from "@/app/server/models/WhatsAppTemplate";
import { schoolFeatureLevels } from "@/app/server/lib/schoolFeatures";
import { consentState, wantsAlert, type WhatsAppAlertKey } from "@/utils/whatsapp";
import { inQuietHours, onTestList, quietHoursEnd, retryDelayMs } from "@/utils/whatsappDelivery";
import { whatsappConfig, type WhatsAppConfig } from "./config";
import { createCloudProvider, createMockProvider, type SendResult, type WhatsAppProvider } from "./provider";
import { pauseTemplate } from "./templates";
import { createUsageTracker } from "./usage";

/**
 * The WhatsApp queue. Alerts are queued (one per dedupe key), then sent in batches by
 * processQueue(), which cron-job.org calls every 5 minutes (and the daily Vercel cron as a backstop).
 * Everything is checked again just before sending: consent, the school's settings, test mode,
 * quiet hours, paused templates, the school's monthly limit and the alert's own condition
 * (e.g. still absent).
 */

export type MessageKind = WhatsAppAlertKey | "test";

type MessageDoc = InstanceType<typeof WhatsAppMessage>;
/** A per-alert check run just before sending: null to send, or why not. */
export type Precheck = (msg: MessageDoc) => Promise<null | { cancel: string } | { skip: string } | { later: Date }>;
const prechecks = new Map<string, Precheck>();
/** Alerts register their own last-minute check (e.g. "is the child still marked absent?"). */
export const registerPrecheck = (kind: MessageKind, fn: Precheck) => void prechecks.set(kind, fn);

/** What to do when WhatsApp can't deliver an alert that was due (e.g. email the parent instead). */
export type Fallback = (msg: MessageDoc, reason: string) => Promise<void>;
const fallbacks = new Map<string, Fallback>();
export const registerFallback = (kind: MessageKind, fn: Fallback) => void fallbacks.set(kind, fn);

/** The alert rules (prechecks and fallbacks) register themselves when this loads. */
const loadAlerts = () => Promise.all([import("./alerts"), import("./fees")]);

/**
 * Runs the alert's fallback once: Meta refused or failed it, or its template is paused.
 * Not for alerts that were cancelled or skipped on purpose (no consent, test mode, corrected).
 */
export async function runFallback(id: unknown, reason: string) {
  try {
    await loadAlerts();
    const msg = await WhatsAppMessage.findOneAndUpdate({ _id: id, fallbackAt: { $exists: false } }, { $set: { fallbackAt: new Date() } }, { new: true });
    if (!msg) return;
    const fn = fallbacks.get(msg.kind);
    if (fn) await fn(msg, reason);
    else await WhatsAppMessage.updateOne({ _id: id }, { $unset: { fallbackAt: "" } });
  } catch (error) {
    console.error("[WhatsApp fallback]", (error as Error)?.message);
  }
}

let providerOverride: WhatsAppProvider | null = null;
/** Tests swap in a mock; nothing else should call this. */
export const setProviderForTests = (p: WhatsAppProvider | null) => void (providerOverride = p);

let mockProvider: WhatsAppProvider | null = null;
export function getProvider(cfg: WhatsAppConfig = whatsappConfig()): WhatsAppProvider {
  if (providerOverride) return providerOverride;
  if (cfg.provider === "mock") return (mockProvider ||= createMockProvider());
  return createCloudProvider({ token: process.env.WHATSAPP_ACCESS_TOKEN || "", phoneNumberId: cfg.phoneNumberId, graphVersion: cfg.graphVersion });
}

export async function getState() {
  return WhatsAppState.findOneAndUpdate({ key: "global" }, { $setOnInsert: { key: "global" } }, { upsert: true, new: true });
}

export type EnqueueInput = {
  kind: MessageKind;
  dedupeKey: string;
  phone: string;
  template: { name: string; language: string };
  bodyParams?: string[];
  buttonParam?: string | null;
  school?: unknown;
  parent?: unknown;
  students?: unknown[];
  sendAt?: Date;
  expiresAt?: Date;
  related?: { kind: string; id: string };
  group?: string;
  createdBy?: unknown;
};

/** Queues an alert once. A second call with the same dedupe key changes nothing. */
export async function enqueue(input: EnqueueInput) {
  const res = await WhatsAppMessage.findOneAndUpdate(
    { dedupeKey: input.dedupeKey },
    {
      $setOnInsert: {
        kind: input.kind,
        dedupeKey: input.dedupeKey,
        phone: input.phone,
        template: input.template,
        bodyParams: input.bodyParams || [],
        buttonParam: input.buttonParam || undefined,
        school: input.school || null,
        parent: input.parent || null,
        students: input.students || [],
        nextAttemptAt: input.sendAt || new Date(),
        expiresAt: input.expiresAt,
        related: input.related,
        group: input.group,
        createdBy: input.createdBy,
        status: "queued",
        attempts: 0,
      },
    },
    { upsert: true, new: true, includeResultMetadata: true }
  );
  return { created: !res.lastErrorObject?.updatedExisting, message: res.value! };
}

/** Why a queued message shouldn't go now: checks shared by every alert. */
async function sharedChecks(msg: MessageDoc, cfg: WhatsAppConfig, now: Date): Promise<null | { cancel: string } | { skip: string } | { later: Date }> {
  if (msg.expiresAt && msg.expiresAt < now) return { skip: "Too late to be useful" };

  // Test mode: only approved test numbers ever get a message (the admin test included)
  if ((cfg.mode === "test" || msg.kind === "test") && !onTestList(msg.phone, cfg.testNumbers)) {
    return { skip: "Test mode: this number isn't on the approved test list" };
  }

  const tpl = await WhatsAppTemplate.findOne({ name: msg.template.name, language: msg.template.language }).select("paused pausedReason").lean<{ paused?: boolean; pausedReason?: string } | null>();
  if (tpl?.paused) return { skip: `Template paused: ${tpl.pausedReason || "by Meta"}` };

  if (msg.kind === "test") return null;

  // The school still wants this alert, and the feature isn't switched off for it
  if (msg.school) {
    const [settings, levels] = await Promise.all([
      WhatsAppSettings.findOne({ school: msg.school }).select("enabled alerts").lean<{ enabled?: boolean; alerts?: Record<string, { on?: boolean }> } | null>(),
      schoolFeatureLevels(String(msg.school)),
    ]);
    if (levels["whatsapp-alerts"] === "off") return { cancel: "WhatsApp alerts are switched off for this school (School Features)" };
    if (!settings?.enabled) return { cancel: "The school turned WhatsApp alerts off" };
    if (!settings.alerts?.[msg.kind]?.on) return { cancel: "The school turned this alert off" };
  }

  // The parent still agrees, for this number and this alert
  if (msg.parent) {
    const parent = await User.findById(msg.parent).select("whatsapp isActive accountStatus").lean<{ whatsapp?: Parameters<typeof consentState>[0]; isActive?: boolean; accountStatus?: string } | null>();
    if (!parent || parent.isActive === false || parent.accountStatus === "deleted") return { cancel: "The parent's account is no longer active" };
    const state = consentState(parent.whatsapp);
    if (!state.active) return { cancel: `No WhatsApp consent (${state.reason || state.status})` };
    if (parent.whatsapp?.phone !== msg.phone) return { cancel: "The parent's number changed after this was queued" };
    if (!wantsAlert(parent.whatsapp, msg.kind as WhatsAppAlertKey)) return { cancel: "The parent turned this alert off" };
  }

  // Not between 8pm and 7am Lagos time
  if (inQuietHours(now)) {
    const end = quietHoursEnd(now);
    if (msg.expiresAt && msg.expiresAt < end) return { skip: "Held for quiet hours (8pm–7am) and too late by morning" };
    return { later: end };
  }
  return null;
}

type RunSummary = { picked: number; sent: number; retrying: number; failed: number; unknown: number; skipped: number; cancelled: number; deferred: number; stoppedBy?: string };

/** Different people messaged in the last 24 hours (Meta's messaging limit counts these). */
async function recentRecipients(now: Date) {
  return new Set<string>(await WhatsAppMessage.distinct("phone", { sentAt: { $gte: new Date(now.getTime() - 86_400_000) } }));
}

/** A message stuck in "sending" (the server stopped mid-send) may have gone: never resend it. */
async function releaseStale(now: Date) {
  await WhatsAppMessage.updateMany(
    { status: "sending", lockedAt: { $lt: new Date(now.getTime() - 10 * 60_000) } },
    { $set: { status: "unknown", lastError: { kind: "unknown", message: "Sending was interrupted. It may or may not have been sent.", at: now } }, $unset: { lockedAt: "" } }
  );
}

/** Sends one claimed message. Returns what happened, and whether the whole run must stop. */
type UsageTracker = ReturnType<typeof createUsageTracker>;

/** Shown in the delivery log as "Sent by email", not as a failure. */
export const FREE_MODE_REASON = "Free mode: sent by email instead of WhatsApp";

/** Whether a template (paid) message may go: only in paid mode, or the admin test in test mode. */
export const templateAllowed = (cfg: WhatsAppConfig, kind: string) => cfg.costMode === "paid" || (kind === "test" && cfg.mode === "test");

async function sendOne(msg: MessageDoc, provider: WhatsAppProvider, cfg: WhatsAppConfig, now: Date, recipients: Set<string>, usage: UsageTracker): Promise<{ outcome: keyof RunSummary; stop?: string }> {
  const check = (await sharedChecks(msg, cfg, now)) || (prechecks.has(msg.kind) ? await prechecks.get(msg.kind)!(msg) : null);
  if (check) {
    if ("later" in check) {
      await WhatsAppMessage.updateOne({ _id: msg._id }, { $set: { status: "queued", nextAttemptAt: check.later }, $unset: { lockedAt: "" } });
      return { outcome: "deferred" };
    }
    const cancelled = "cancel" in check;
    await WhatsAppMessage.updateOne({ _id: msg._id }, { $set: { status: cancelled ? "cancelled" : "skipped", skipReason: cancelled ? check.cancel : check.skip }, $unset: { lockedAt: "" } });
    if (!cancelled && check.skip.startsWith("Template paused")) await runFallback(msg._id, check.skip);
    return { outcome: cancelled ? "cancelled" : "skipped" };
  }

  // Free mode: never send a template Meta charges for. The one exception is the admin's test
  // message in test mode (Meta's test number to an approved number). The alert goes by email instead.
  if (!templateAllowed(cfg, msg.kind)) {
    const reason = msg.kind === "test" ? "Free mode: test messages only go in test mode (approved numbers)" : FREE_MODE_REASON;
    await WhatsAppMessage.updateOne({ _id: msg._id }, { $set: { status: "skipped", skipReason: reason }, $unset: { lockedAt: "" } });
    if (msg.kind !== "test") await runFallback(msg._id, reason);
    return { outcome: "skipped" };
  }

  // The school's monthly limit: once reached, alerts go by email until next month
  if (msg.school && msg.kind !== "test" && !(await usage.allow(msg.school))) {
    const reason = "This school's monthly WhatsApp limit is reached";
    await WhatsAppMessage.updateOne({ _id: msg._id }, { $set: { status: "skipped", skipReason: reason }, $unset: { lockedAt: "" } });
    await usage.reached(msg.school);
    await runFallback(msg._id, reason);
    return { outcome: "skipped" };
  }

  // Meta's messaging limit: new people per 24 hours
  if (!recipients.has(msg.phone) && recipients.size >= cfg.dailyRecipientLimit) {
    await WhatsAppMessage.updateOne({ _id: msg._id }, { $set: { status: "queued", nextAttemptAt: new Date(now.getTime() + 3_600_000), skipReason: "Waiting: Meta's daily limit of different people reached" }, $unset: { lockedAt: "" } });
    return { outcome: "deferred" };
  }

  const attempts = msg.attempts + 1;
  await WhatsAppMessage.updateOne({ _id: msg._id }, { $set: { attempts } });
  const sendResult = await provider.sendTemplate({ to: msg.phone, template: msg.template, bodyParams: msg.bodyParams, buttonParam: msg.buttonParam });
  const at = new Date();

  if (sendResult.ok && "id" in sendResult) {
    const result = sendResult;
    // A status from the webhook may already be here (it can beat this save): keep the furthest one
    await WhatsAppMessage.updateOne({ _id: msg._id, status: "sending" }, { $set: { status: "sent", waMessageId: result.id, sentAt: at }, $unset: { lockedAt: "", lastError: "", skipReason: "" } });
    await WhatsAppMessage.updateOne({ _id: msg._id, waMessageId: { $exists: false } }, { $set: { waMessageId: result.id, sentAt: at } });
    // The estimate, unless Meta already said this one wasn't charged
    await WhatsAppMessage.updateOne({ _id: msg._id, estimatedCost: { $exists: false } }, { $set: { estimatedCost: cfg.costPerMessage } });
    recipients.add(msg.phone);
    if (msg.school) await usage.record(msg.school);
    return { outcome: "sent" };
  }

  const result = sendResult as Extract<SendResult, { ok: false }>;
  const lastError = { code: result.code ?? undefined, kind: result.kind, message: result.message, at };
  switch (result.kind) {
    case "auth":
    case "config":
      // Not this message's fault: put it back untouched and stop until the token is fixed
      await WhatsAppMessage.updateOne({ _id: msg._id }, { $set: { status: "queued", attempts: msg.attempts, lastError }, $unset: { lockedAt: "" } });
      await WhatsAppState.updateOne({ key: "global" }, { $set: { authError: { message: result.message, at } } }, { upsert: true });
      return { outcome: "deferred", stop: result.message };
    case "retryable": {
      const wait = retryDelayMs(attempts);
      if (wait == null) {
        await WhatsAppMessage.updateOne({ _id: msg._id }, { $set: { status: "failed", failedAt: at, lastError }, $unset: { lockedAt: "" } });
        await runFallback(msg._id, result.message);
        return { outcome: "failed" };
      }
      await WhatsAppMessage.updateOne({ _id: msg._id }, { $set: { status: "queued", nextAttemptAt: new Date(at.getTime() + wait), lastError }, $unset: { lockedAt: "" } });
      return { outcome: "retrying", stop: result.code === 130429 ? "Meta asked us to slow down" : undefined };
    }
    case "template-paused":
      await pauseTemplate(msg.template.name, msg.template.language, result.message);
      await WhatsAppMessage.updateOne({ _id: msg._id }, { $set: { status: "skipped", skipReason: `Template paused: ${result.message}`, lastError }, $unset: { lockedAt: "" } });
      await runFallback(msg._id, result.message);
      return { outcome: "skipped" };
    case "unknown":
      await WhatsAppMessage.updateOne({ _id: msg._id }, { $set: { status: "unknown", lastError }, $unset: { lockedAt: "" } });
      return { outcome: "unknown" };
    default:
      await WhatsAppMessage.updateOne({ _id: msg._id }, { $set: { status: "failed", failedAt: at, lastError }, $unset: { lockedAt: "" } });
      await runFallback(msg._id, result.message);
      return { outcome: "failed" };
  }
}

/**
 * Sends what's due, oldest first, until `limit` messages or the time budget runs out.
 * Safe to run twice at once: each message is claimed atomically before it is sent.
 */
export async function processQueue({ limit = 50, timeBudgetMs = 40_000, onlyId }: { limit?: number; timeBudgetMs?: number; onlyId?: string } = {}) {
  await connectDB();
  const started = Date.now();
  const cfg = whatsappConfig();
  const summary: RunSummary = { picked: 0, sent: 0, retrying: 0, failed: 0, unknown: 0, skipped: 0, cancelled: 0, deferred: 0 };
  const now = new Date();
  await releaseStale(now);
  await loadAlerts();
  const { reconcileUnmatched } = await import("./webhook");
  await reconcileUnmatched().catch((e) => console.error("[WhatsApp reconcile]", e?.message));

  const state = await getState();
  if (state.emergencyStop) {
    summary.stoppedBy = "Emergency stop is on";
  } else {
    const provider = getProvider(cfg);
    const recipients = await recentRecipients(now);
    const usage = createUsageTracker(now);
    while (summary.picked < limit && Date.now() - started < timeBudgetMs) {
      const filter: Record<string, unknown> = { status: "queued", nextAttemptAt: { $lte: new Date() } };
      if (onlyId) filter._id = new mongoose.Types.ObjectId(onlyId);
      const msg = await WhatsAppMessage.findOneAndUpdate(filter, { $set: { status: "sending", lockedAt: new Date() } }, { sort: { nextAttemptAt: 1 }, new: true });
      if (!msg) break;
      summary.picked++;
      let r: Awaited<ReturnType<typeof sendOne>>;
      try {
        r = await sendOne(msg, provider, cfg, new Date(), recipients, usage);
      } catch (error) {
        // Our own error before or after the call to Meta: whether it went is unclear, so don't resend
        console.error("[WhatsApp send error]", (error as Error)?.message);
        await WhatsAppMessage.updateOne({ _id: msg._id, status: "sending" }, { $set: { status: "unknown", lastError: { kind: "unknown", message: "An error on our side while sending. It may or may not have been sent.", at: new Date() } }, $unset: { lockedAt: "" } });
        r = { outcome: "unknown" };
      }
      (summary[r.outcome] as number)++;
      if (r.outcome === "sent") await WhatsAppState.updateOne({ key: "global", "authError.at": { $exists: true } }, { $unset: { authError: "" } });
      if (r.stop) {
        summary.stoppedBy = r.stop;
        break;
      }
      if (onlyId) break;
    }
  }
  await WhatsAppState.updateOne({ key: "global" }, { $set: { lastRunAt: new Date(), lastRun: { ...summary, mode: cfg.mode, ms: Date.now() - started } } }, { upsert: true });
  return { ...summary, mode: cfg.mode };
}

/** Cancels everything still waiting for a number (the parent replied STOP). */
export async function cancelQueuedFor(phone: string, reason: string) {
  const r = await WhatsAppMessage.updateMany({ phone, status: "queued" }, { $set: { status: "cancelled", skipReason: reason } });
  return r.modifiedCount;
}
