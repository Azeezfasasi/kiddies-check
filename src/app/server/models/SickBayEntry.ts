import mongoose from "mongoose";
import { defineModel } from "./defineModel";
import { ENTRY_KINDS, OUTCOMES } from "@/utils/sickBay";

/**
 * The sick bay and medicine log: one entry per visit to the sick bay, or per dose of medicine
 * given at school. It belongs to the school that wrote it (it stays there if the pupil moves).
 * Like health records, log entries in ActivityLog name the pupil, never the details.
 */
const medicineSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    dose: { type: String, trim: true, maxlength: 60, default: "" },
    at: { type: Date, required: true },
  },
  { _id: false }
);

const sickBayEntrySchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
    /** The pupil's class at the time, so the day's log can be filtered by class */
    class: { type: mongoose.Schema.Types.ObjectId, ref: "Class", default: null },
    kind: { type: String, enum: ENTRY_KINDS, required: true },
    at: { type: Date, required: true },
    complaint: { type: String, trim: true, maxlength: 200, default: "" },
    temperature: { type: Number, min: 30, max: 45, default: null },
    action: { type: String, trim: true, maxlength: 300, default: "" },
    medicines: { type: [medicineSchema], default: [] },
    outcome: { type: String, enum: OUTCOMES, default: "class" },
    notes: { type: String, trim: true, maxlength: 500, default: "" },
    tellParent: { type: Boolean, default: true },
    /** When the parent's alert went (null: not told, or the school chose not to) */
    parentToldAt: { type: Date, default: null },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

sickBayEntrySchema.index({ school: 1, at: -1 });
sickBayEntrySchema.index({ student: 1, at: -1 });

export default defineModel("SickBayEntry", sickBayEntrySchema);
