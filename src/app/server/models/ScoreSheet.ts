import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * A class score sheet: one assessment for a whole class, saved as a group (see
 * src/app/server/lib/scoreSheets.ts). Each student's score is a normal Assessment record with
 * `scoreSheet` set to this sheet's id, so every report, chart and Stars calculation keeps working.
 * Absent and blank students have no Assessment record; they are kept here with any remark.
 */
const otherSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
    status: { type: String, enum: ["absent", "blank"], required: true },
    remark: { type: String, trim: true, maxlength: 300, default: "" },
  },
  { _id: false }
);

const scoreSheetSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    class: { type: mongoose.Schema.Types.ObjectId, ref: "Class", required: true },
    subject: { type: mongoose.Schema.Types.ObjectId, ref: "Subject", required: true },
    topics: [{ type: mongoose.Schema.Types.ObjectId, ref: "Topic" }],
    assessmentType: { type: String, enum: ["assignment", "classwork", "test", "project", "participation", "exam"], required: true },
    title: { type: String, trim: true, maxlength: 80, default: "" },
    // Lower-case title with single spaces, for the "this sheet already exists" check
    titleKey: { type: String, default: "" },
    // The day (stored at 00:00 UTC)
    date: { type: Date, required: true },
    week: { type: Number, required: true },
    year: { type: Number, required: true },
    maxScore: { type: Number, required: true },
    others: { type: [otherSchema], default: [] },
    // Goes up by one on every save; a save based on an older version is refused (two people editing)
    version: { type: Number, default: 1 },
    // The last save request applied, so a retried save isn't applied twice
    lastSaveId: { type: String, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

// One sheet per class, subject, type, title and day
scoreSheetSchema.index({ school: 1, class: 1, subject: 1, assessmentType: 1, titleKey: 1, date: 1 }, { unique: true });
// Recent sheets for a class and subject
scoreSheetSchema.index({ school: 1, class: 1, subject: 1, date: -1 });

export default defineModel("ScoreSheet", scoreSheetSchema);
