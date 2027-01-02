import mongoose from "mongoose";
import ReportCard from "@/app/server/models/ReportCard";
import ReportCardSettings from "@/app/server/models/ReportCardSettings";
import Student from "@/app/server/models/Student";
import { notifyUser } from "@/app/server/lib/notifications/notify";
import { onReportCardPublished } from "@/app/server/lib/whatsapp/alerts";
import { onReportCardPublishedPush } from "@/app/server/lib/push/alerts";
import { signoffSnapshot } from "@/utils/reportCardSignoff";
import { dataKey, missingParts, reviewStatus } from "@/utils/reportCardReview";

type Id = import("mongoose").Types.ObjectId | string;
type CardDoc = {
  _id: Id;
  school: Id;
  student: Id;
  class?: Id;
  createdBy?: Id;
  cardType: string;
  term?: string;
  academicYear?: string;
  status: string;
  pendingStatus?: string | null;
  pendingEdit?: Record<string, unknown> | null;
  fieldConfig?: Record<string, unknown> | null;
  review?: { action: string; by?: Id; at?: Date; reason?: string }[];
  signoff?: unknown;
  [k: string]: unknown;
};

/** Whether the school asks leaders to approve report cards. */
export async function approvalOn(schoolId: Id) {
  const s = await ReportCardSettings.findOne({ school: schoolId }).select("requireApproval").lean<{ requireApproval?: boolean } | null>();
  return !!s?.requireApproval;
}

/** The card as it will look once approved (changes waiting, if any, on top of the approved card). */
export function proposed(card: CardDoc) {
  const key = dataKey(card.cardType);
  const edit = card.pendingEdit ?? {};
  return { ...card, [key]: edit[key] ?? card[key], term: (edit.term as string) ?? card.term, academicYear: (edit.academicYear as string) ?? card.academicYear };
}

/** What's missing on a card (checked on what will be approved). */
export const missingOf = (card: CardDoc) => {
  const p = proposed(card);
  return missingParts(card.cardType, p[dataKey(card.cardType)] as Record<string, unknown>, card.fieldConfig as never);
};

/** Parents are told once per card: the first time it's approved. The alert keys make retries safe too. */
export async function tellParents(card: CardDoc) {
  const first = await ReportCard.updateOne({ _id: card._id, parentsNotifiedAt: null }, { $set: { parentsNotifiedAt: new Date() } });
  if (!first.modifiedCount) return;
  const c = { _id: card._id, school: card.school, student: card.student, term: card.term, academicYear: card.academicYear };
  await onReportCardPublished(c).catch((e) => console.error("[Report card WhatsApp]", e?.message));
  await onReportCardPublishedPush(c).catch((e) => console.error("[Report card push]", e?.message));
}

/** Tells whoever sent the card for approval (or wrote it) what happened. */
async function tellTeacher(card: CardDoc, approved: boolean, reason: string) {
  const sender = [...(card.review ?? [])].reverse().find((r) => r.action === "submitted")?.by ?? card.createdBy;
  if (!sender) return;
  const student = await Student.findById(card.student).select("firstName lastName").lean<{ firstName?: string; lastName?: string } | null>();
  const name = [student?.firstName, student?.lastName].filter(Boolean).join(" ") || "a pupil";
  const at = Date.now();
  await notifyUser({
    userId: sender,
    kind: "report-card-reviews",
    key: `report-card-review:${String(card._id)}:${approved ? "approved" : "returned"}:${at}`,
    title: approved ? "Report card approved" : "Report card sent back",
    body: approved ? `${name}'s report card was approved. Parents can see it now.` : `${name}'s report card was sent back: ${reason}`,
    url: `/dashboard/report-cards/${String(card._id)}`,
    school: card.school,
  }).catch((e) => console.error("[Report card review notice]", e?.message));
}

export class ReviewError extends Error {
  constructor(
    message: string,
    public status = 400
  ) {
    super(message);
  }
}

type Outcome = { id: string; ok: boolean; message?: string };

/**
 * Approves cards that are awaiting approval: a first approval publishes the card (and tells
 * parents, once); approving changes to an approved card puts them on the card. Each card moves
 * only from "awaiting approval", so a repeated request does nothing twice.
 */
export async function approveCards(user: { _id: Id }, schoolId: string, ids: string[]): Promise<Outcome[]> {
  const out: Outcome[] = [];
  const settings = await ReportCardSettings.findOne({ school: schoolId }).select("signoff").lean<{ signoff?: unknown } | null>();
  for (const id of ids) {
    if (!mongoose.isValidObjectId(id)) {
      out.push({ id, ok: false, message: "Not a report card" });
      continue;
    }
    const card = await ReportCard.findOne({ _id: id, school: schoolId }).lean<CardDoc | null>();
    if (!card) {
      out.push({ id, ok: false, message: "Report card not found" });
      continue;
    }
    if (reviewStatus(card) !== "awaiting") {
      out.push({ id, ok: false, message: reviewStatus(card) === "approved" ? "Already approved" : "Not awaiting approval" });
      continue;
    }
    const entry = { action: "approved", by: user._id, at: new Date(), reason: "" };
    let done;
    if (card.status === "submitted") {
      done = await ReportCard.findOneAndUpdate(
        { _id: id, status: "submitted" },
        { $set: { status: "published", signoff: card.signoff ?? signoffSnapshot(settings?.signoff) }, $push: { review: entry } },
        { new: true }
      ).lean<CardDoc | null>();
    } else {
      const edit = card.pendingEdit ?? {};
      const key = dataKey(card.cardType);
      const set: Record<string, unknown> = { pendingEdit: null, pendingStatus: null };
      if (edit[key] !== undefined) set[key] = edit[key];
      for (const k of ["notes", "term", "academicYear"]) if (edit[k] !== undefined) set[k] = edit[k];
      done = await ReportCard.findOneAndUpdate({ _id: id, status: "published", pendingStatus: "submitted" }, { $set: set, $push: { review: entry } }, { new: true }).lean<CardDoc | null>();
    }
    if (!done) {
      out.push({ id, ok: false, message: "Someone else changed it meanwhile" });
      continue;
    }
    await tellParents(done);
    await tellTeacher(done, true, "");
    out.push({ id, ok: true });
  }
  return out;
}

/** Sends cards awaiting approval back to their teacher, with a reason. Parents keep seeing any approved version. */
export async function returnCards(user: { _id: Id }, schoolId: string, ids: string[], reason: string): Promise<Outcome[]> {
  const why = reason.trim();
  if (why.length < 3) throw new ReviewError("Say why you're sending it back");
  if (why.length > 500) throw new ReviewError("Keep the reason under 500 characters");
  const out: Outcome[] = [];
  for (const id of ids) {
    if (!mongoose.isValidObjectId(id)) {
      out.push({ id, ok: false, message: "Not a report card" });
      continue;
    }
    const entry = { action: "returned", by: user._id, at: new Date(), reason: why };
    const done =
      (await ReportCard.findOneAndUpdate({ _id: id, school: schoolId, status: "submitted" }, { $set: { status: "returned" }, $push: { review: entry } }, { new: true }).lean<CardDoc | null>()) ||
      (await ReportCard.findOneAndUpdate(
        { _id: id, school: schoolId, status: "published", pendingStatus: "submitted" },
        { $set: { pendingStatus: "returned" }, $push: { review: entry } },
        { new: true }
      ).lean<CardDoc | null>());
    if (!done) {
      out.push({ id, ok: false, message: "Not awaiting approval" });
      continue;
    }
    await tellTeacher(done, false, why);
    out.push({ id, ok: true });
  }
  return out;
}

/**
 * Saving a card when the school asks leaders to approve, by someone who can't approve: they can
 * keep it as a draft or send it for approval, never publish it. Changes to an approved card wait
 * for approval while parents keep seeing the approved card. Returns the update to make.
 */
export function teacherSave(existing: CardDoc | null, wanted: string | undefined, userId: Id) {
  const wantsSubmit = wanted === "published" || wanted === "submitted";
  const entry = { action: "submitted", by: userId, at: new Date(), reason: "" };
  if (!existing) return wantsSubmit ? { status: "submitted", review: [entry] } : { status: "draft" };
  if (existing.status === "published") return { publishedEdit: true, pendingStatus: "submitted", push: entry };
  if (wantsSubmit) return { status: "submitted", push: existing.status === "submitted" ? null : entry };
  // Keeping it in the state it's in (a sent-back card stays sent back until it's sent again)
  return { status: existing.status === "submitted" ? "submitted" : existing.status === "returned" ? "returned" : "draft" };
}
