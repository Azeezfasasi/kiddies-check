/**
 * The WhatsApp message templates, exactly as they are submitted to Meta (Utility category).
 * Pure module: the queue, the settings previews, the email fallback and the tests all use it.
 *
 * Rules kept here on purpose: the school's name is in every message; no scores, grades, amounts
 * owed beyond the balance reminder, or other sensitive details; links need a sign-in.
 */

export type TemplateKey = "absence" | "absenceCorrection" | "results" | "cbt" | "fees";

export type TemplateDef = {
  /** Name in Meta (lower case, underscores) */
  name: string;
  language: string;
  category: "UTILITY";
  /** Body with {{1}}, {{2}}, ... placeholders */
  body: string;
  /** What each placeholder holds, in order, with a sample for Meta's review */
  params: { label: string; sample: string }[];
  /** A fixed "visit website" button (no variable part), or null */
  button: { text: string; path: string } | null;
};

export const TEMPLATES: Record<TemplateKey, TemplateDef> = {
  absence: {
    name: "kc_absence_alert",
    language: "en",
    category: "UTILITY",
    body: "Kiddies Check: today's attendance at {{1}} ({{2}}) shows {{3}} as absent. If this is unexpected, please contact the school.",
    params: [
      { label: "School", sample: "Holy Kids School" },
      { label: "Date", sample: "Mon 12 Jan" },
      { label: "Child or children", sample: "Ada" },
    ],
    button: null,
  },
  absenceCorrection: {
    name: "kc_absence_correction",
    language: "en",
    category: "UTILITY",
    body: "Kiddies Check: a correction from {{1}}. {{2}} is no longer marked absent today ({{3}}). Sorry for the earlier message.",
    params: [
      { label: "School", sample: "Holy Kids School" },
      { label: "Child", sample: "Ada" },
      { label: "Date", sample: "Mon 12 Jan" },
    ],
    button: null,
  },
  results: {
    name: "kc_report_card_ready",
    language: "en",
    category: "UTILITY",
    body: "Kiddies Check: {{1}} has published new report cards ({{2}}) for {{3}}. Sign in to Kiddies Check to view them.",
    params: [
      { label: "School", sample: "Holy Kids School" },
      { label: "Term", sample: "First Term 2026/2027" },
      { label: "Child or children", sample: "Ada" },
    ],
    button: { text: "View report card", path: "/dashboard/my-children" },
  },
  cbt: {
    name: "kc_cbt_results_ready",
    language: "en",
    category: "UTILITY",
    body: "Kiddies Check: {{1}} has released the results of {{2}} for {{3}}. Sign in to Kiddies Check to view them.",
    params: [
      { label: "School", sample: "Holy Kids School" },
      { label: "Exam", sample: "Mathematics mid-term test" },
      { label: "Child or children", sample: "Ada" },
    ],
    button: { text: "View results", path: "/dashboard/my-children" },
  },
  fees: {
    name: "kc_fee_reminder",
    language: "en",
    category: "UTILITY",
    body: "Kiddies Check: a reminder from {{1}} that the {{2}} school fees for {{3}} have an outstanding balance of {{4}} (due date: {{5}}). Sign in to Kiddies Check to view the bill.",
    params: [
      { label: "School", sample: "Holy Kids School" },
      { label: "Term", sample: "First Term 2026/2027" },
      { label: "Child or children", sample: "Ada" },
      { label: "Balance", sample: "₦25,000" },
      { label: "Due date", sample: "Mon 12 Jan" },
    ],
    button: { text: "View bill", path: "/dashboard/my-children" },
  },
};

/**
 * A safe template value: Meta refuses new lines, tabs and runs of spaces in parameters, and long
 * values look broken on a phone.
 */
export function cleanParam(value: unknown, max = 60) {
  const s = String(value ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s || "-";
}

/** "Ada", "Ada and Tolu", "Ada, Tolu and Kemi" (first names, each once, in the given order). */
export function joinNames(names: string[]) {
  const list = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  if (list.length <= 1) return list[0] || "your child";
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

/** The message text with its placeholders filled in (previews and email fallback). */
export function renderTemplate(key: TemplateKey, params: string[]) {
  return TEMPLATES[key].body.replace(/\{\{(\d+)\}\}/g, (_m, n) => params[Number(n) - 1] ?? "");
}

/** The sample text, for the settings preview and for Meta's review. */
export const sampleText = (key: TemplateKey) => renderTemplate(key, TEMPLATES[key].params.map((p) => p.sample));

/** "Mon 12 Jan" for a Lagos date "2027-01-12". */
export function shortDate(ymd: string) {
  const d = new Date(`${ymd}T12:00:00Z`);
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** "First Term 2026/2027" from the report card's term and academic year. */
export function termLabel(term: unknown, academicYear: unknown) {
  const t = String(term ?? "").trim();
  const nice = t.replace(/\b\w/g, (c) => c.toUpperCase());
  const withTerm = nice && !/term/i.test(nice) ? `${nice} Term` : nice;
  return [withTerm, String(academicYear ?? "").trim()].filter(Boolean).join(" ") || "this term";
}

/** "₦25,000" or "₦25,000.50" (Nigerian naira, as on the bills). */
export function naira(amount: unknown) {
  const n = Math.round((Number(amount) || 0) * 100) / 100;
  const whole = Number.isInteger(n);
  return `₦${n.toLocaleString("en-NG", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}
