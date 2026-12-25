/**
 * WhatsApp replies (free mode): a parent messages Kiddies Check and gets an answer straight away.
 * Pure module (no database): what the parent asked for, and the wording of each answer.
 *
 * Replies are normal text messages, sent only within 24 hours of the parent's message (Meta's
 * customer service window). They only show the parent's own children, never scores or grades.
 */

export type ReplyIntent = "menu" | "attendance" | "fees" | "results" | "contact" | "start";

/** Replies per number per Lagos day, so one person can't use up the shared free allowance. */
export const DAILY_REPLY_LIMIT = 5;
/** Meta's free replies per business number per month, and where we warn and stop. */
export const FREE_REPLIES_PER_MONTH = 1000;
export const FREE_REPLIES_WARN_AT = 800;
export const FREE_REPLIES_STOP_AT = 950;
/** Reply only inside Meta's 24-hour window (with a margin for slow processing). */
export const REPLY_WINDOW_MS = 23.5 * 3_600_000;
/** WhatsApp allows 4,096 characters; keep answers short enough to read on a phone. */
const MAX_REPLY_LENGTH = 1500;

/** What the parent asked for. Anything we don't recognise gets the menu. (STOP is handled first, elsewhere.) */
export function replyIntent(text: string): ReplyIntent {
  const t = String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (/^start$|^unstop$|^resume$/.test(t)) return "start";
  if (/^1$|^one$|attendance|absent|present|today/.test(t)) return "attendance";
  if (/^2$|^two$|\bfees?\b|balance|bill|payment|owe/.test(t)) return "fees";
  if (/^3$|^three$|result|report|card|cbt|exam|grade|score/.test(t)) return "results";
  if (/^4$|^four$|contact|school|phone|call|address/.test(t)) return "contact";
  return "menu";
}

const tidy = (s: string) => {
  const clean = s.replace(/\n{3,}/g, "\n\n").trim();
  return clean.length > MAX_REPLY_LENGTH ? `${clean.slice(0, MAX_REPLY_LENGTH - 1).trimEnd()}…` : clean;
};
const list = (names: string[]) => {
  const n = [...new Set(names.filter(Boolean))];
  return n.length <= 1 ? n[0] || "" : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
};

export const MENU_LINES = ["1 – Attendance today", "2 – Fees", "3 – Results", "4 – Contact the school"];

export function menuText(firstName: string, schools: string[]) {
  const hi = firstName ? `Hi ${firstName}` : "Hi";
  const at = schools.length ? ` for ${list(schools)}` : "";
  return tidy(`${hi}, this is Kiddies Check${at}. Reply with a number:\n${MENU_LINES.join("\n")}\n\nReply STOP to stop WhatsApp messages.`);
}

/** No child details: the number matched no parent account, or more than one. */
export function unmatchedText(appUrl: string) {
  return tidy(
    `Hello, this is Kiddies Check. We can't match this WhatsApp number to one parent account, so we can't share any child's details here.\n\nPlease sign in at ${appUrl} and turn on WhatsApp alerts for this number in your profile, or contact your child's school.`
  );
}

export const optedOutText = () => "WhatsApp messages from Kiddies Check are turned off for this number. Reply START to turn them back on.";

export const notEnabledText = (schools: string[]) =>
  tidy(`${schools.length ? list(schools) : "Your child's school"} hasn't turned on WhatsApp updates yet. You can see everything when you sign in to Kiddies Check.`);

const ATTENDANCE_WORD: Record<string, string> = { present: "present", absent: "absent", late: "late", excused: "excused" };

export type AttendanceRow = { child: string; school: string; status: string | null };
export function attendanceText(dateLabel: string, rows: AttendanceRow[], schoolDay: boolean) {
  if (!rows.length) return "We couldn't find any children linked to your account.";
  if (!schoolDay && rows.every((r) => !r.status)) return `No school today (${dateLabel}).`;
  const lines = rows.map((r) => `${r.child} – ${r.status ? ATTENDANCE_WORD[r.status] || r.status : "not marked yet"}`);
  return tidy(`Attendance today (${dateLabel}):\n${lines.join("\n")}`);
}

export type FeeRow = { child: string; term: string; balance: string; due: string | null };
export function feesText(rows: FeeRow[], children: string[], link: string) {
  if (!rows.length) return tidy(`No unpaid school fees for ${list(children) || "your children"}.`);
  const lines = rows.slice(0, 10).map((r) => `${r.child} – ${r.term}: ${r.balance} outstanding${r.due ? ` (due ${r.due})` : ""}`);
  return tidy(`School fees:\n${lines.join("\n")}\n\nSign in to view the bill: ${link}`);
}

export type ResultRow = { child: string; what: string };
export function resultsText(rows: ResultRow[], link: string) {
  if (!rows.length) return tidy(`No new results yet. Sign in to see past results: ${link}`);
  const lines = rows.slice(0, 10).map((r) => `${r.child} – ${r.what}`);
  return tidy(`Results ready to view:\n${lines.join("\n")}\n\nSign in to see them: ${link}`);
}

export type ContactRow = { school: string; phone?: string | null; email?: string | null };
export function contactText(rows: ContactRow[]) {
  if (!rows.length) return "Please contact your child's school directly.";
  const lines = rows.map((r) => [r.school, r.phone, r.email].filter(Boolean).join(" · "));
  return tidy(`Contact the school:\n${lines.join("\n")}`);
}
