import mongoose from "mongoose";
import { defineModel } from "./defineModel";

const allowanceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    kind: { type: String, enum: ["housing", "transport", "other"], default: "other" },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

/**
 * A pay grade (e.g. "Teacher Grade 2"): monthly basic pay and allowances shared by everyone on it,
 * so a raise for the grade updates them all. Archived grades keep past records readable.
 */
const payGradeSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    basic: { type: Number, required: true, min: 0 },
    allowances: { type: [allowanceSchema], default: [] },
    archived: { type: Boolean, default: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

payGradeSchema.index({ school: 1, archived: 1, name: 1 });

export { allowanceSchema };
export default defineModel("PayGrade", payGradeSchema);
