/**
 * WhatsApp delivery rules: message statuses, Meta error handling, retries, quiet hours, STOP
 * replies, webhook parsing and signature checks. Pure module (no database, no secrets), so it can
 * be tested directly with made-up Meta payloads.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

// ---------------------------------------------------------------------------------------------
// Statuses
// ---------------------------------------------------------------------------------------------

/**
 * queued → sending → sent → delivered → read, or failed.
 * unknown: the request may or may not have reached Meta, so it is never sent again automatically.
 * cancelled: no longer needed (e.g. the absence was corrected, the parent replied STOP).
 * skipped: not sent on purpose (no consent, test mode, template paused, too late, ...).
 */
export const MESSAGE_STATUSES = ["queued", "sending", "unknown", "sent", "delivered", "read", "failed", "cancelled", "skipped"] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];
export type MetaStatus = "sent" | "delivered" | "read" | "failed";

const RANK: Record<string, number> = { queued: 0, sending: 1, unknown: 1, sent: 2, delivered: 3, read: 4 };

/**
 * The status after Meta reports `incoming`, or null to ignore it. Webhooks can arrive twice and out
 * of order: a status never moves backwards (read stays read when a late "delivered" arrives), and
 * "failed" only counts before the message was delivered.
 */
export function mergeStatus(current: string, incoming: string): MessageStatus | null {
  if (current === "cancelled" || current === "skipped") return null;
  if (incoming === "failed") return current === "failed" || (RANK[current] ?? 0) >= RANK.delivered ? null : "failed";
  if (!(incoming in RANK) || incoming === "queued" || incoming === "sending" || incoming === "unknown") return null;
  if (current === "failed") return RANK[incoming] >= RANK.delivered ? (incoming as MessageStatus) : null;
  return RANK[incoming] > (RANK[current] ?? 0) ? (incoming as MessageStatus) : null;
}

// ---------------------------------------------------------------------------------------------
// Meta errors
// ---------------------------------------------------------------------------------------------

export type ErrorKind = "retryable" | "permanent" | "template-paused" | "auth" | "config" | "unknown";

/** Temporary problems at Meta: safe to try again later. */
const RETRYABLE = new Set([130429, 131056, 80007, 4, 131000, 131016, 133004, 2, 131057]);
const TEMPLATE_PAUSED = new Set([132015, 132016]);
/** Expired or wrong access token, or the token lacks permission. */
const AUTH = new Set([190, 102, 10, 200, 3]);

export const AUTH_EXPIRED_MESSAGE =
  "The WhatsApp access token has expired or isn't valid. Create a new token in Meta (WhatsApp > API Setup, or a System User token) and update WHATSAPP_ACCESS_TOKEN in Vercel and .env.local, then redeploy.";

const FRIENDLY: Record<number, string> = {
  131030: "This number isn't on the allowed list of Meta's test number. Add it in Meta (WhatsApp > API Setup > To) first.",
  131026: "This number can't receive WhatsApp messages (it may not use WhatsApp).",
  131047: "More than 24 hours since the parent last wrote: only approved templates can be sent.",
  131049: "Meta held this message back to protect the parent from too many business messages.",
  131050: "The parent has stopped marketing messages from businesses on WhatsApp.",
  132000: "The template's details didn't match what was sent.",
  132001: "The template doesn't exist in Meta for this language, or isn't approved yet.",
  132015: "Meta paused this template because of low quality.",
  132016: "Meta disabled this template.",
  130429: "Too many messages at once: Meta asked us to slow down.",
  131056: "Too many messages to this number in a short time.",
  130472: "This number is part of a Meta experiment and can't receive this message.",
};

/** How a Meta error should be handled. `http` is the HTTP status when there was no error code. */
export function classifyMetaError(code: number | null | undefined, http?: number): { kind: ErrorKind; message: string } {
  if (code != null) {
    if (AUTH.has(code)) return { kind: "auth", message: AUTH_EXPIRED_MESSAGE };
    if (TEMPLATE_PAUSED.has(code)) return { kind: "template-paused", message: FRIENDLY[code] };
    if (RETRYABLE.has(code)) return { kind: "retryable", message: FRIENDLY[code] || `A temporary problem at Meta (code ${code}).` };
    return { kind: "permanent", message: FRIENDLY[code] || `Meta refused this message (code ${code}).` };
  }
  if (http === 401) return { kind: "auth", message: AUTH_EXPIRED_MESSAGE };
  if (http === 429) return { kind: "retryable", message: "Too many messages at once: Meta asked us to slow down." };
  // A 5xx or garbled answer: Meta may have accepted the message, so it is never resent automatically
  return { kind: "unknown", message: `Meta's answer was unclear (HTTP ${http ?? "none"}). It may or may not have been sent.` };
}

/** Tries in total for a temporary failure (the first try plus up to 3 retries). */
export const MAX_ATTEMPTS = 4;
const RETRY_DELAYS_MIN = [1, 5, 15];

/** Wait before the next try, after `attempts` tries so far, or null when it's time to give up. */
export function retryDelayMs(attempts: number): number | null {
  if (attempts >= MAX_ATTEMPTS) return null;
  return RETRY_DELAYS_MIN[Math.min(attempts - 1, RETRY_DELAYS_MIN.length - 1)] * 60_000;
}

// ---------------------------------------------------------------------------------------------
// Quiet hours (Africa/Lagos is UTC+1 all year, no daylight saving)
// ---------------------------------------------------------------------------------------------

const LAGOS_OFFSET_MS = 60 * 60_000;
export const QUIET_START_HOUR = 20; // 8pm
export const QUIET_END_HOUR = 7; // 7am

/** The Lagos calendar date, e.g. "2026-12-25", for a moment in time. */
export function lagosDate(at: Date = new Date()) {
  return new Date(at.getTime() + LAGOS_OFFSET_MS).toISOString().slice(0, 10);
}

/** The moment Lagos clocks show `hour`:00 on the Lagos date `ymd`. */
export function lagosTime(ymd: string, hour: number) {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) - LAGOS_OFFSET_MS + hour * 3_600_000);
}

export function inQuietHours(at: Date = new Date()) {
  const h = new Date(at.getTime() + LAGOS_OFFSET_MS).getUTCHours();
  return h >= QUIET_START_HOUR || h < QUIET_END_HOUR;
}

/** When quiet hours end: 7am Lagos time today (before 7am) or tomorrow (after 8pm). */
export function quietHoursEnd(at: Date = new Date()) {
  const ymd = lagosDate(at);
  const sevenToday = lagosTime(ymd, QUIET_END_HOUR);
  if (at < sevenToday) return sevenToday;
  return new Date(sevenToday.getTime() + 86_400_000);
}

// ---------------------------------------------------------------------------------------------
// Test mode and phone numbers in Meta's format
// ---------------------------------------------------------------------------------------------

/** Meta's `to` and `wa_id`: digits only, no "+". */
export const metaNumber = (e164: string) => e164.replace(/\D/g, "");
export const fromMetaNumber = (waId: string) => `+${String(waId).replace(/\D/g, "")}`;

/** Approved test numbers from a comma-separated setting, in +234... form. Bad entries are dropped. */
export function parseTestNumbers(raw: string | undefined | null): string[] {
  return [...new Set(String(raw || "").split(/[,;\s]+/).map((s) => s.replace(/[^\d+]/g, "")).filter((s) => /^\+?\d{8,15}$/.test(s)).map((s) => `+${s.replace(/\D/g, "")}`))];
}

export const onTestList = (e164: string, list: string[]) => list.includes(`+${metaNumber(e164)}`);

// ---------------------------------------------------------------------------------------------
// STOP replies
// ---------------------------------------------------------------------------------------------

const STOP_WORDS = new Set(["stop", "stop all", "stopall", "unsubscribe", "cancel", "end", "quit", "opt out", "optout", "stop alerts", "stop messages"]);

/** Whether a parent's reply means "stop sending me these". */
export function isStopMessage(text: string | null | undefined) {
  if (!text) return false;
  const t = text.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  return STOP_WORDS.has(t);
}

// ---------------------------------------------------------------------------------------------
// Webhook signature and payload
// ---------------------------------------------------------------------------------------------

/** Checks X-Hub-Signature-256 ("sha256=<hex>") against the raw request body and the app secret. */
export function verifySignature(rawBody: string | Buffer, header: string | null | undefined, appSecret: string | undefined) {
  if (!appSecret || !header || !header.startsWith("sha256=")) return false;
  const given = Buffer.from(header.slice(7), "hex");
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export type StatusUpdate = {
  waMessageId: string;
  status: MetaStatus;
  at: Date | null;
  recipient: string | null;
  error: { code: number | null; message: string } | null;
  category: string | null;
  billable: boolean | null;
};
export type InboundMessage = { id: string; from: string | null; userId: string | null; text: string; at: Date | null };
export type TemplateEvent = {
  type: "status" | "category";
  name: string;
  language: string;
  event: string | null;
  reason: string | null;
  previousCategory: string | null;
  newCategory: string | null;
};
export type ParsedWebhook = { phoneNumberIds: string[]; statuses: StatusUpdate[]; inbound: InboundMessage[]; templates: TemplateEvent[]; links: { waId: string; userId: string }[] };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : null);
const when = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : null;
};

/** Pulls what we use out of a Meta webhook body. Anything unexpected is skipped, never thrown. */
export function parseWebhook(payload: unknown): ParsedWebhook {
  const out: ParsedWebhook = { phoneNumberIds: [], statuses: [], inbound: [], templates: [], links: [] };
  for (const entry of arr(obj(payload).entry)) {
    for (const change of arr(obj(entry).changes)) {
      const field = str(obj(change).field);
      const value = obj(obj(change).value);
      if (field === "messages") {
        const pid = str(obj(value.metadata).phone_number_id);
        if (pid && !out.phoneNumberIds.includes(pid)) out.phoneNumberIds.push(pid);
        for (const s of arr(value.statuses)) {
          const o = obj(s);
          const id = str(o.id);
          const status = str(o.status);
          if (!id || !status || !["sent", "delivered", "read", "failed"].includes(status)) continue;
          const e = obj(arr(o.errors)[0]);
          const pricing = obj(o.pricing);
          out.statuses.push({
            waMessageId: id,
            status: status as MetaStatus,
            at: when(o.timestamp),
            recipient: str(o.recipient_id),
            error: arr(o.errors).length ? { code: Number.isFinite(Number(e.code)) ? Number(e.code) : null, message: str(obj(e.error_data).details) || str(e.message) || str(e.title) || "" } : null,
            category: str(pricing.category),
            billable: typeof pricing.billable === "boolean" ? pricing.billable : null,
          });
        }
        for (const c of arr(value.contacts)) {
          const waId = str(obj(c).wa_id);
          const userId = str(obj(c).user_id);
          if (waId && userId) out.links.push({ waId, userId });
        }
        for (const m of arr(value.messages)) {
          const o = obj(m);
          const id = str(o.id);
          if (!id) continue;
          const text = str(obj(o.text).body) || str(obj(o.button).text) || str(obj(obj(o.interactive).button_reply).title) || "";
          out.inbound.push({ id, from: str(o.from), userId: str(o.user_id) || str(o.from_user_id), text, at: when(o.timestamp) });
        }
      } else if (field === "message_template_status_update" || field === "template_category_update") {
        const name = str(value.message_template_name);
        if (!name) continue;
        out.templates.push({
          type: field === "template_category_update" ? "category" : "status",
          name,
          language: str(value.message_template_language) || "",
          event: str(value.event),
          reason: str(value.reason) || str(obj(value.other_info).description),
          previousCategory: str(value.previous_category),
          newCategory: str(value.new_category) || str(value.correct_category),
        });
      }
    }
  }
  return out;
}

/** Template events that mean "don't use this template now". */
export const TEMPLATE_STOP_EVENTS = new Set(["PAUSED", "DISABLED", "REJECTED", "PENDING_DELETION", "DELETED", "ARCHIVED", "LIMIT_EXCEEDED"]);

// ---------------------------------------------------------------------------------------------
// School days (absence alerts): not at weekends or on the academic calendar's holidays
// ---------------------------------------------------------------------------------------------

/** Saturday or Sunday, for a Lagos date "2026-12-26". */
export function isWeekend(ymd: string) {
  const day = new Date(`${ymd}T12:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

/**
 * Whether a holiday falls on the Lagos date `ymd`. Holiday dates may be saved as midnight UTC or
 * midnight Lagos time; either way the Lagos date is the holiday.
 */
export function isHolidayOn(ymd: string, holidayDates: (Date | string | null | undefined)[]) {
  return holidayDates.some((d) => {
    if (!d) return false;
    const at = new Date(d);
    if (Number.isNaN(at.getTime())) return false;
    // Midnight UTC is 1am in Lagos and midnight Lagos is 11pm UTC the day before: both read as the same Lagos date
    return lagosDate(at) === ymd;
  });
}

/** A Lagos date moved by whole days: addDays("2027-01-31", 1) is "2027-02-01". */
export function addDays(ymd: string, days: number) {
  return new Date(Date.parse(`${ymd}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * The due dates whose bills get a fee reminder today: a reminder "7 days before" goes today for
 * bills due in 7 days' time. Returns due date → offset.
 */
export function feeDueDatesFor(today: string, offsets: number[]) {
  const map = new Map<string, number>();
  for (const n of offsets) map.set(addDays(today, -n), n);
  return map;
}

/** A bill that still needs paying (not paid, waived, carried forward or overpaid). */
export const billOwing = (bill: { status?: string | null; balance?: number | null; waived?: boolean | null } | null | undefined) =>
  !!bill && !bill.waived && (bill.status === "unpaid" || bill.status === "partial") && (Number(bill.balance) || 0) > 0;

// ---------------------------------------------------------------------------------------------
// Monthly limits (Lagos calendar months)

/** "2027-01" for any moment in January 2027, Lagos time. */
export const monthKey = (at: Date = new Date()) => lagosDate(at).slice(0, 7);

/** The moment the Lagos month containing `at` began. */
export const lagosMonthStart = (at: Date = new Date()) => lagosTime(`${monthKey(at)}-01`, 0);

export const LIMIT_WARN_SHARE = 0.8;

/** Where a school stands against its monthly limit. A limit of 0 means WhatsApp is stopped. */
export function usageLevel(used: number, limit: number) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  const reached = used >= limit;
  return { used, limit, left: Math.max(0, limit - used), pct, reached, warn: !reached && used >= Math.ceil(limit * LIMIT_WARN_SHARE) };
}

/** "₦1,234" for an estimate (whole naira unless it's under ₦100). */
export function estimateLabel(naira: number) {
  const n = Math.max(0, Number(naira) || 0);
  return `₦${n.toLocaleString("en-NG", { maximumFractionDigits: n < 100 ? 2 : 0 })}`;
}
