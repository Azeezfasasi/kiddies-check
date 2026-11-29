/**
 * The head teacher's sign-off printed on report cards, so a school doesn't have to print
 * every card and sign it by hand.
 *
 * The school keeps one sign-off in its report card settings. When a card is published, the
 * sign-off is copied onto the card (`ReportCard.signoff`), so updating it next term (new
 * date, new resumption date, a new head teacher) doesn't change cards already sent home.
 * Drafts preview the school's current sign-off.
 */

export interface ReportCardSignoff {
  /** Print the sign-off on published cards. Off means the card keeps its blank lines. */
  enabled: boolean;
  /** e.g. "Mrs. A. Okafor" */
  name: string;
  /** e.g. "Head Teacher", "Principal", "Proprietress" */
  title: string;
  signatureUrl: string;
  stampUrl: string;
  /** YYYY-MM-DD, printed next to the signature. Empty: the day the card was published. */
  signedDate: string;
  /** Printed as the head teacher's comment on every card. Empty: a blank line to write on. */
  comment: string;
  /** YYYY-MM-DD, for "Please return this card to the school on … when next term begins". */
  nextTermBegins: string;
}

export const SIGNOFF_TITLES = ["Head Teacher", "Headmaster", "Headmistress", "Principal", "Proprietor", "Proprietress", "School Manager", "Director"] as const;

export const EMPTY_SIGNOFF: ReportCardSignoff = {
  enabled: false,
  name: "",
  title: "Head Teacher",
  signatureUrl: "",
  stampUrl: "",
  signedDate: "",
  comment: "",
  nextTermBegins: "",
};

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const isoDate = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : "");
// Only images we host (Cloudinary over https) can be printed on a card
const imageUrl = (v: unknown) => {
  const s = text(v, 500);
  return /^https:\/\/res\.cloudinary\.com\/[^\s"'<>]+$/.test(s) ? s : "";
};

/** A complete, safe sign-off from whatever was stored or sent. */
export function cleanSignoff(raw: unknown): ReportCardSignoff {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    enabled: s.enabled === true,
    name: text(s.name, 120),
    title: text(s.title, 60) || EMPTY_SIGNOFF.title,
    signatureUrl: imageUrl(s.signatureUrl),
    stampUrl: imageUrl(s.stampUrl),
    signedDate: isoDate(s.signedDate),
    comment: text(s.comment, 500),
    nextTermBegins: isoDate(s.nextTermBegins),
  };
}

/** What a sign-off needs before it can go on a card. Empty when it's ready. */
export function signoffProblems(s: ReportCardSignoff): string[] {
  if (!s.enabled) return [];
  const missing: string[] = [];
  if (!s.signatureUrl) missing.push("a signature");
  if (!s.name) missing.push("the signer's name");
  return missing;
}

/**
 * The copy stored on a card when it's published: the date is fixed to the publish day when
 * the school didn't set one. Null when the school isn't using a sign-off.
 */
export function signoffSnapshot(raw: unknown, publishedOn = new Date()): (ReportCardSignoff & { publishedAt: string }) | null {
  const s = cleanSignoff(raw);
  if (!s.enabled || signoffProblems(s).length) return null;
  const today = publishedOn.toISOString().slice(0, 10);
  return { ...s, signedDate: s.signedDate || today, publishedAt: publishedOn.toISOString() };
}

/** "12 December 2026" from YYYY-MM-DD (read as a calendar date, so no timezone shift). */
export function formatSignoffDate(iso: string, withWeekday = false): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric", ...(withWeekday ? { weekday: "long" } : {}) });
}

/**
 * The sign-off to print on a card: its own copy once published; the school's current one
 * while it's still a draft (as a preview). Published cards from before the school set a
 * sign-off keep their blank lines.
 */
export function signoffForCard(card: { status?: string; signoff?: unknown } | null | undefined, schoolSignoff: unknown): ReportCardSignoff | null {
  if (card?.signoff) return cleanSignoff({ ...(card.signoff as object), enabled: true });
  if (card?.status === "published") return null;
  const live = cleanSignoff(schoolSignoff);
  return live.enabled && !signoffProblems(live).length ? live : null;
}
