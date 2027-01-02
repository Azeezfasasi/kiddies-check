import mongoose from "mongoose";
import { defineModel } from "./defineModel";

const reportCardSchema = new mongoose.Schema(
  {
    school: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "School",
      required: [true, "School is required"],
      index: true,
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: [true, "Student is required"],
      index: true,
    },
    class: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Class",
      required: [true, "Class is required"],
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Creator is required"],
      index: true,
    },
    cardType: {
      type: String,
      enum: ["nursery", "primary", "secondary"],
      required: [true, "Card type is required"],
      index: true,
    },
    term: {
      type: String,
      required: [true, "Term is required"],
      trim: true,
    },
    academicYear: {
      type: String,
      required: [true, "Academic year is required"],
      trim: true,
    },
    status: {
      type: String,
      // submitted = awaiting approval, returned = sent back (only used when the school asks leaders to approve)
      enum: ["draft", "submitted", "returned", "published"],
      default: "draft",
      index: true,
    },
    nurseryData: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    primaryData: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    secondaryData: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
    },
    // The school's field settings for this card type when the card was created, so later
    // settings changes don't alter existing cards. Null for cards made before settings existed.
    fieldConfig: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    // The head teacher's sign-off as it was when the card was published, so changing it next
    // term doesn't alter cards already sent home. Null for drafts and older cards.
    signoff: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    // A teacher's changes to an approved card, waiting for approval. Parents keep seeing the card as
    // it was approved (the fields above) until a leader approves these changes.
    // { nurseryData?, primaryData?, secondaryData?, notes?, term?, academicYear? }
    pendingEdit: { type: mongoose.Schema.Types.Mixed, default: null },
    // Where those changes are: "submitted" (awaiting approval) or "returned" (sent back)
    pendingStatus: { type: String, enum: ["submitted", "returned", null], default: null },
    // Who submitted, approved or sent back the card, and when (newest last)
    review: {
      type: [
        {
          _id: false,
          action: { type: String, enum: ["submitted", "approved", "returned"], required: true },
          by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
          at: { type: Date, default: Date.now },
          reason: { type: String, trim: true, maxlength: 500, default: "" },
        },
      ],
      default: [],
    },
    // First time parents were told about this card (they're told once per card)
    parentsNotifiedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

reportCardSchema.index({ school: 1, cardType: 1, createdAt: -1 });
reportCardSchema.index({ school: 1, student: 1, term: 1, academicYear: 1 }, { unique: false });

export default defineModel("ReportCard", reportCardSchema);
