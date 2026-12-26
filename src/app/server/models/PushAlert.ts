import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * An alert waiting to be told to a parent (bell and phone), checked again when it's due: absence
 * (waits 15 minutes so a wrong mark can be corrected first), report cards and CBT results (wait
 * 10 minutes so a publish by mistake can be undone).
 *
 * One per child per day for absence, one per report card / exam per child for results (dedupeKey).
 * Brothers and sisters due together go as one notification: the others are marked "combined"
 * with combinedInto pointing at the one that was sent.
 */
export const PUSH_ALERT_STATUSES = ["queued", "sending", "sent", "combined", "cancelled", "skipped"] as const;

const pushAlertSchema = new mongoose.Schema(
  {
    dedupeKey: { type: String, required: true, unique: true },
    kind: { type: String, required: true },
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
    /** The attendance record, report card or exam attempt, checked again just before sending */
    related: { type: mongoose.Schema.Types.ObjectId },
    /** Alerts that may go together, e.g. "absence:2026-12-28" */
    group: { type: String, required: true },
    ymd: { type: String, required: true },
    sendAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    status: { type: String, enum: PUSH_ALERT_STATUSES, default: "queued" },
    lockedAt: Date,
    sentAt: Date,
    combinedInto: { type: mongoose.Schema.Types.ObjectId, ref: "PushAlert" },
    /** The bell entry it became (the one that was sent, for combined alerts too) */
    notification: { type: mongoose.Schema.Types.ObjectId, ref: "UserNotification" },
    /** The children told in that one notification */
    students: [{ type: mongoose.Schema.Types.ObjectId, ref: "Student" }],
    skipReason: String,
    correctedAt: Date,
  },
  { timestamps: true }
);

pushAlertSchema.index({ status: 1, sendAt: 1 });
pushAlertSchema.index({ user: 1, group: 1, status: 1 });
// Kept a month for the record, then removed
pushAlertSchema.index({ createdAt: 1 }, { expireAfterSeconds: 31 * 86_400 });

export default defineModel("PushAlert", pushAlertSchema);
