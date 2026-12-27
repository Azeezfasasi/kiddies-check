import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * A loan or salary advance a school gave a staff member, repaid from their pay. Each approved
 * payroll that takes a repayment adds it here; reopening that payroll takes it back off. The
 * balance is the amount less the repayments.
 */
const staffLoanSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    kind: { type: String, enum: ["loan", "advance"], default: "loan" },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    amount: { type: Number, required: true, min: 0 },
    // Taken each month until it's repaid (the last one can be smaller)
    monthly: { type: Number, required: true, min: 0 },
    // The first payroll month that takes a repayment, "2026-06"
    startPeriod: { type: String, required: true },
    // "done" once repaid; "stopped" when the school stops taking repayments
    status: { type: String, enum: ["active", "done", "stopped"], default: "active" },
    repayments: {
      type: [
        {
          run: { type: mongoose.Schema.Types.ObjectId, ref: "PayRun", required: true },
          period: { type: String, required: true },
          amount: { type: Number, required: true, min: 0 },
          _id: false,
        },
      ],
      default: [],
    },
    note: { type: String, trim: true, maxlength: 300, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

staffLoanSchema.index({ school: 1, user: 1, status: 1 });

export default defineModel("StaffLoan", staffLoanSchema);
