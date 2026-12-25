/**
 * WhatsApp alerts: the alert types, consent wording and rules shared by the server and screens.
 * Pure module (no database), so it can be used anywhere and tested directly.
 */

export const WHATSAPP_ALERTS = [
  {
    key: "absence",
    label: "Absence alerts",
    description: "When a child is marked absent today. Sent 15 minutes after marking, and cancelled if the mark is corrected.",
    preview: "Kiddies Check: today's attendance at {school} ({date}) shows {child} as absent. If this is unexpected, please contact the school.",
  },
  {
    key: "fees",
    label: "Fee reminders",
    description: "Polite reminders about an unpaid balance, on the days you choose around the due date. Paid and waived bills are skipped.",
    preview: "Kiddies Check: a reminder from {school} that the {term} school fees for {child} have an outstanding balance of {balance} (due date: {due date}). Sign in to Kiddies Check to view the bill.",
  },
  {
    key: "results",
    label: "Report cards",
    description: "When a child's report card is published. Never includes scores or grades.",
    preview: "Kiddies Check: {school} has published new report cards ({term}) for {child}. Sign in to Kiddies Check to view them.",
  },
  {
    key: "cbt",
    label: "CBT results",
    description: "When staff close a CBT exam that a child took. Never includes scores.",
    preview: "Kiddies Check: {school} has released the results of {exam} for {child}. Sign in to Kiddies Check to view them.",
  },
] as const;

export type WhatsAppAlertKey = (typeof WHATSAPP_ALERTS)[number]["key"];
export const WHATSAPP_ALERT_KEYS = WHATSAPP_ALERTS.map((a) => a.key) as WhatsAppAlertKey[];
export const isWhatsAppAlert = (v: unknown): v is WhatsAppAlertKey => typeof v === "string" && (WHATSAPP_ALERT_KEYS as string[]).includes(v);
export const alertLabel = (key: string) => WHATSAPP_ALERTS.find((a) => a.key === key)?.label || key;

// ---------------------------------------------------------------------------------------------
// Consent

/** Change this when the wording changes, so each consent records which version the parent saw. */
export const CONSENT_VERSION = "2026-12-v1";

/** What the parent agrees to. It names Kiddies Check (the sender) and the school, as Meta requires. */
export function consentWording(schoolNames: string[] | string | null | undefined) {
  const names = (Array.isArray(schoolNames) ? schoolNames : schoolNames ? [schoolNames] : []).map((n) => n.trim()).filter(Boolean);
  const schools = names.length === 0 ? "my child's school" : names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Send me WhatsApp alerts from Kiddies Check about my child at ${schools}: absences, fee reminders and results. I can turn this off at any time, or reply STOP.`;
}

export const CONSENT_SOURCES = ["registration", "profile", "staff", "stop-reply", "start-reply"] as const;
export type ConsentSource = (typeof CONSENT_SOURCES)[number];

/** How a parent told the school directly. */
export const STAFF_CONSENT_METHODS = [
  { key: "in-person", label: "In person" },
  { key: "paper-form", label: "Signed paper form" },
  { key: "phone-call", label: "Phone call" },
  { key: "other", label: "Another way (add a note)" },
] as const;
export type StaffConsentMethod = (typeof STAFF_CONSENT_METHODS)[number]["key"];
export const isStaffConsentMethod = (v: unknown): v is StaffConsentMethod => STAFF_CONSENT_METHODS.some((m) => m.key === v);

export type ConsentStatus = "none" | "granted" | "withdrawn";

type WhatsAppFields = {
  phone?: string | null;
  phoneStatus?: string | null;
  consent?: { status?: string | null; phone?: string | null; source?: string | null } | null;
  alerts?: Partial<Record<WhatsAppAlertKey, boolean | null>> | null;
} | null | undefined;

/**
 * Consent only counts for the number it was given for, while the number is valid. A number
 * that changed since needs consent again. Nothing is assumed from a number being on file.
 */
export function consentState(wa: WhatsAppFields): { status: ConsentStatus; active: boolean; reason: string } {
  const status = (wa?.consent?.status as ConsentStatus) || "none";
  if (status === "withdrawn") return { status, active: false, reason: "WhatsApp alerts are turned off" };
  if (status !== "granted") return { status: "none", active: false, reason: "No consent recorded" };
  if (wa?.phoneStatus !== "valid" || !wa?.phone) return { status, active: false, reason: "The phone number isn't valid" };
  if (wa.consent?.phone !== wa.phone) return { status, active: false, reason: "The phone number changed since consent was given" };
  return { status, active: true, reason: "" };
}

/** A parent's choice for one alert type: on unless they turned it off. */
export const wantsAlert = (wa: WhatsAppFields, key: WhatsAppAlertKey) => wa?.alerts?.[key] !== false;

/** A parent who turned WhatsApp off themselves (or replied STOP) can only turn it back on themselves. */
export const parentOptedOut = (wa: WhatsAppFields) => wa?.consent?.status === "withdrawn" && ["profile", "stop-reply"].includes(wa?.consent?.source || "");

// ---------------------------------------------------------------------------------------------
// School settings

/** Fee reminder days, relative to the due date (negative = before). */
export const FEE_OFFSET_MIN = -30;
export const FEE_OFFSET_MAX = 30;
export const DEFAULT_FEE_OFFSETS = [-7, 0, 7];
export const feeOffsetLabel = (n: number) => (n === 0 ? "On the due date" : n < 0 ? `${-n} day${n === -1 ? "" : "s"} before` : `${n} day${n === 1 ? "" : "s"} after`);

export function cleanFeeOffsets(input: unknown): number[] | null {
  if (!Array.isArray(input)) return null;
  const nums = input.map((n) => Number(n));
  if (nums.some((n) => !Number.isInteger(n) || n < FEE_OFFSET_MIN || n > FEE_OFFSET_MAX)) return null;
  const unique = [...new Set(nums)].sort((a, b) => a - b);
  return unique.length >= 1 && unique.length <= 5 ? unique : null;
}

export type SchoolAlertSettings = { enabled: boolean; alerts: Record<WhatsAppAlertKey, { on: boolean }>; feeOffsets: number[] };
export const DEFAULT_SCHOOL_SETTINGS: SchoolAlertSettings = {
  enabled: false,
  alerts: { absence: { on: false }, fees: { on: false }, results: { on: false }, cbt: { on: false } },
  feeOffsets: DEFAULT_FEE_OFFSETS,
};
