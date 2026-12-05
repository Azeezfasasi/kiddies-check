import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * A record of a student, staff member or parent moved from one school to another by a
 * platform admin. The people's records stay where they were; this logs who moved, where,
 * when, by whom, and what changed (new enrolment, class handovers, parent access).
 */
const transferSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["student", "staff", "parent"], required: true, index: true },
    fromSchool: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, index: true },
    toSchool: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, index: true },
    // Students: the record at the old school and the new one created at the new school
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student" },
    newStudent: { type: mongoose.Schema.Types.ObjectId, ref: "Student" },
    // Staff and parents
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    role: String,
    // Display name at the time of the transfer, so the log reads well even if records change
    name: String,
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // What changed: enrolment numbers, class, parent access, handovers
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    note: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true }
);

transferSchema.index({ createdAt: -1 });

export default defineModel("Transfer", transferSchema);
