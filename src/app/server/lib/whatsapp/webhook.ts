import { createHash } from "node:crypto";
import User from "@/app/server/models/User";
import WhatsAppMessage from "@/app/server/models/WhatsAppMessage";
import WhatsAppWebhookEvent from "@/app/server/models/WhatsAppWebhookEvent";
import { setConsent } from "@/app/server/lib/whatsappConsent";
import { fromMetaNumber, isStopMessage, mergeStatus, parseWebhook, type StatusUpdate } from "@/utils/whatsappDelivery";
import { whatsappConfig } from "./config";
import { cancelQueuedFor, runFallback } from "./queue";
import { applyTemplateEvent, pauseTemplate } from "./templates";
import { applyReplyStatus, handleInbound } from "./replies";

/**
 * Meta's webhook: delivery statuses, STOP replies and template changes. Each call is saved first
 * (so nothing is lost if processing fails) and recognised by the hash of its body, so a repeated
 * delivery does nothing. Statuses can arrive in any order; they never move a message backwards.
 */

export const bodyHash = (raw: string) => createHash("sha256").update(raw).digest("hex");

/** Saves the event. Returns null when this exact body was already received. */
export async function saveEvent(raw: string, payload: unknown) {
  const fields = [...new Set(((payload as { entry?: { changes?: { field?: string }[] }[] })?.entry || []).flatMap((e) => (e.changes || []).map((c) => String(c.field || ""))))];
  try {
    const doc = await WhatsAppWebhookEvent.create({ hash: bodyHash(raw), payload, fields });
    return doc._id;
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) return null;
    throw error;
  }
}

/** Applies one status update. Returns false when the message isn't known (yet). */
export async function applyStatus(s: StatusUpdate) {
  const msg = await WhatsAppMessage.findOne({ waMessageId: s.waMessageId }).select("status template sentAt deliveredAt readAt");
  // Not an alert: it may be a free reply to a parent
  if (!msg) return applyReplyStatus(s.waMessageId, s.status, s.at);
  const next = mergeStatus(msg.status, s.status);
  const set: Record<string, unknown> = {};
  if (s.category) set.category = s.category;
  if (s.billable != null) set.billable = s.billable;
  if (s.billable === false) set.estimatedCost = 0; // Meta didn't charge for it (e.g. inside a free window)
  const at = s.at || new Date();
  // Record each step's time even when it arrives late (delivered after read, say)
  if (s.status === "sent") set.sentAt = at;
  if (s.status === "delivered") set.deliveredAt = at;
  if (s.status === "read") set.readAt = at;
  if (next) {
    set.status = next;
    set.statusAt = at;
    if (next === "failed") {
      set.failedAt = at;
      set.lastError = { code: s.error?.code ?? undefined, kind: "permanent", message: s.error?.message || "Meta couldn't deliver this message.", at };
    }
  }
  // Only fill step times that are missing, so repeats don't move them
  for (const k of ["sentAt", "deliveredAt", "readAt"]) if (k in set && (msg as unknown as Record<string, unknown>)[k]) delete set[k];
  if (Object.keys(set).length) await WhatsAppMessage.updateOne({ _id: msg._id }, { $set: set });
  if (next === "failed") await runFallback(msg._id, s.error?.message || "Meta couldn't deliver this message.");
  if (s.status === "failed" && (s.error?.code === 132015 || s.error?.code === 132016)) {
    await pauseTemplate(msg.template.name, msg.template.language, s.error.code === 132015 ? "Meta paused this template because of low quality." : "Meta disabled this template.");
  }
  return true;
}

/** The parent replied STOP: WhatsApp off for every account on that number, and nothing more is sent. */
export async function optOut(from: string | null, userId: string | null) {
  const or: Record<string, unknown>[] = [];
  const phone = from ? fromMetaNumber(from) : null;
  if (phone) or.push({ "whatsapp.phone": phone });
  if (userId) or.push({ "whatsapp.waUserId": userId });
  if (!or.length) return 0;
  const users = await User.find({ $or: or });
  for (const u of users) {
    await setConsent(u, { status: "withdrawn", source: "stop-reply", wording: "Replied STOP on WhatsApp" }, u);
  }
  const numbers = new Set<string>([...(phone ? [phone] : []), ...users.map((u) => u.whatsapp?.phone).filter(Boolean) as string[]]);
  for (const n of numbers) await cancelQueuedFor(n, "The parent replied STOP");
  return users.length;
}

/** Processes a saved event. Safe to run more than once. */
export async function processEvent(eventId: unknown) {
  const ev = await WhatsAppWebhookEvent.findById(eventId);
  if (!ev || ev.processedAt) return;
  try {
    const parsed = parseWebhook(ev.payload);
    const ours = whatsappConfig().phoneNumberId;
    // Ignore messages for another number on the same Meta app
    const forUs = !ours || !parsed.phoneNumberIds.length || parsed.phoneNumberIds.includes(ours);
    const unmatched: Record<string, unknown>[] = [];
    if (forUs) {
      for (const l of parsed.links) await User.updateMany({ "whatsapp.phone": fromMetaNumber(l.waId) }, { $set: { "whatsapp.waUserId": l.userId } });
      for (const s of parsed.statuses) {
        if (!(await applyStatus(s))) unmatched.push({ waMessageId: s.waMessageId, status: s.status, at: s.at, errorCode: s.error?.code ?? undefined, errorMessage: s.error?.message, category: s.category ?? undefined, billable: s.billable ?? undefined });
      }
      for (const m of parsed.inbound) {
        // STOP always wins and gets no reply; anything else gets a free reply (once per message)
        if (isStopMessage(m.text)) await optOut(m.from, m.userId);
        else await handleInbound(m).catch((e) => console.error("[WhatsApp reply]", e?.message));
      }
    }
    for (const t of parsed.templates) await applyTemplateEvent(t);
    await WhatsAppWebhookEvent.updateOne({ _id: ev._id }, { $set: { processedAt: new Date(), unmatched }, $unset: { error: "" } });
  } catch (error) {
    console.error("[WhatsApp webhook processing]", (error as Error)?.message);
    await WhatsAppWebhookEvent.updateOne({ _id: ev._id }, { $set: { error: String((error as Error)?.message || error).slice(0, 300) } });
  }
}

/**
 * Retries what couldn't be applied: events that failed to process, and statuses that arrived
 * before we had saved the message id. Runs with each queue run; gives up after 2 days.
 */
export async function reconcileUnmatched() {
  const since = new Date(Date.now() - 2 * 86_400_000);
  const failed = await WhatsAppWebhookEvent.find({ processedAt: { $exists: false }, receivedAt: { $gte: since, $lt: new Date(Date.now() - 60_000) } }).select("_id").limit(50).lean();
  for (const e of failed) await processEvent(e._id);

  const pending = await WhatsAppWebhookEvent.find({ "unmatched.0": { $exists: true }, receivedAt: { $gte: since } }).limit(50);
  for (const ev of pending) {
    const left = [];
    for (const u of ev.unmatched) {
      const ok = await applyStatus({
        waMessageId: u.waMessageId!,
        status: u.status as StatusUpdate["status"],
        at: u.at || null,
        recipient: null,
        error: u.errorCode != null || u.errorMessage ? { code: u.errorCode ?? null, message: u.errorMessage || "" } : null,
        category: u.category || null,
        billable: u.billable ?? null,
      });
      if (!ok) left.push(u);
    }
    if (left.length !== ev.unmatched.length) await WhatsAppWebhookEvent.updateOne({ _id: ev._id }, { $set: { unmatched: left } });
  }
}
