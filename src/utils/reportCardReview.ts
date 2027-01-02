import { fieldOn, groupOn, type TypeConfig } from "@/utils/reportCardConfig";

/**
 * Report card approval ("Leaders approve report cards", a school setting). The same rules are used
 * by the server, the website and the phone app.
 *
 *   draft    → submitted (awaiting approval) → published (approved: parents can see it)
 *                       ↘ returned (sent back, with a reason) → submitted again
 *
 * A teacher's later edits to an approved card wait in `pendingEdit` (with `pendingStatus`), and
 * parents keep seeing the approved card until the edits are approved.
 */

export type CardStatus = "draft" | "submitted" | "returned" | "published";
export type ReviewStatus = "draft" | "awaiting" | "returned" | "approved";

export const REVIEW_LABEL: Record<ReviewStatus, string> = {
  draft: "Draft",
  awaiting: "Awaiting approval",
  returned: "Sent back",
  approved: "Approved",
};

/** Who may approve report cards or send them back: school leaders and learning specialists (and KiddiesCheck admins). */
export const canApproveReportCards = (role: string | null | undefined) => role === "admin" || role === "school-leader" || role === "learning-specialist";

/** Only a school leader turns "Leaders approve report cards" on or off. */
export const canSetReportCardApproval = (role: string | null | undefined) => role === "school-leader";

type CardLike = { status?: string | null; pendingStatus?: string | null };

/** The status staff see. An approved card with changes waiting shows those changes' status. */
export function reviewStatus(card: CardLike): ReviewStatus {
  if (card.status === "published") return card.pendingStatus === "submitted" ? "awaiting" : card.pendingStatus === "returned" ? "returned" : "approved";
  if (card.status === "submitted") return "awaiting";
  if (card.status === "returned") return "returned";
  return "draft";
}

/** Whether parents can see this card now (the last approved version, even while changes wait). */
export const parentsCanSee = (card: CardLike) => card.status === "published";

type Loose = Record<string, unknown>;
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";

/**
 * What's missing before approving: scores (a subject with no marks, or a rating not given) and
 * comments (the card's comment boxes all empty). Only fields the school uses are checked.
 */
export function missingParts(cardType: string, data: Loose | null | undefined, config?: TypeConfig | null) {
  const d = (data ?? {}) as Loose;
  const missing: ("scores" | "comments")[] = [];
  if (cardType === "nursery") {
    const ratings = Array.isArray(d.ratingData) ? (d.ratingData as Loose[]).filter((r) => r.type === undefined || r.type === "question") : [];
    if (groupOn(config, "ratings") && (!ratings.length || ratings.some((r) => !r.rating))) missing.push("scores");
    const comments = Array.isArray(d.generalComments) ? d.generalComments : [];
    if (groupOn(config, "generalComments") && comments.every(blank)) missing.push("comments");
    return missing;
  }
  const subjects = Array.isArray(d.subjects) ? (d.subjects as Loose[]) : [];
  if (groupOn(config, "subjects") && (!subjects.length || subjects.some((s) => blank(s.total) && blank(s.continuousAssess) && blank(s.testScore)))) missing.push("scores");
  // Comments: flagged when every comment box the school uses is empty
  const boxes = [
    ["conduct", "comments"],
    ["conduct", "remarks"],
    ["sports", "comments"],
  ].filter(([g, f]) => fieldOn(config, g, f));
  if (boxes.length && boxes.every(([g, f]) => blank(((d[g] ?? {}) as Loose)[f]))) missing.push("comments");
  return missing;
}

/** The data a card type keeps its contents in. */
export const dataKey = (cardType: string) => (cardType === "nursery" ? "nurseryData" : cardType === "secondary" ? "secondaryData" : "primaryData");
