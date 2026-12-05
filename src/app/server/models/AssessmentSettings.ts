import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * A school's usual "scored out of" for each assessment type (see src/utils/assessmentScoring.ts).
 * Missing types count as 100.
 */
const assessmentSettingsSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, unique: true, index: true },
    maxScores: { type: mongoose.Schema.Types.Mixed, default: {} },
    // The school's grading scale: [{ grade, min (percentage it starts at), remark }]. Empty = WAEC.
    gradeScale: { type: mongoose.Schema.Types.Mixed, default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default defineModel("AssessmentSettings", assessmentSettingsSchema);
