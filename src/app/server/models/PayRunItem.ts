import mongoose from "mongoose";
import { defineModel } from "./defineModel";
import { allowanceSchema } from "./PayGrade";

const lineSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

/**
 * One person in a pay run: a copy of their pay details when the run was started (or refreshed),
 * this month's one-offs, and the worked-out payslip. The copy means later changes to someone's pay
 * details, a grade or the school's rules never change a run that already exists.
 */
const payRunItemSchema = new mongoose.Schema(
  {
    run: { type: mongoose.Schema.Types.ObjectId, ref: "PayRun", required: true },
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, default: "" },
    role: { type: String, default: "" },
    gradeName: { type: String, default: "" },

    // Copied from their pay details
    basic: { type: Number, default: 0 },
    allowances: { type: [allowanceSchema], default: [] },
    deductions: { type: [lineSchema], default: [] },
    annualRent: { type: Number, default: 0 },
    paye: { type: Boolean, default: true },
    pension: { type: Boolean, default: true },
    nhf: { type: Boolean, default: true },
    bank: {
      name: { type: String, default: "" },
      accountNumber: { type: String, default: "", select: false },
      accountLast4: { type: String, default: "" },
      accountName: { type: String, default: "" },
    },

    // This month only
    included: { type: Boolean, default: true },
    bonuses: { type: [lineSchema], default: [] },
    oneOffDeductions: { type: [lineSchema], default: [] },
    unpaidDays: { type: Number, default: 0, min: 0 },
    // Loan and advance repayments taken this month (see StaffLoan); can be changed in a draft
    loans: {
      type: [
        {
          loan: { type: mongoose.Schema.Types.ObjectId, ref: "StaffLoan", required: true },
          name: { type: String, default: "" },
          amount: { type: Number, default: 0, min: 0 },
          // Changed for this month by hand: kept when the draft is refreshed
          custom: { type: Boolean, default: false },
          _id: false,
        },
      ],
      default: [],
    },
    note: { type: String, trim: true, maxlength: 300, default: "" },

    // Approved runs: whether the money reached them (see the "payment" action on the run)
    payment: {
      status: { type: String, enum: ["pending", "paid", "failed"], default: "pending" },
      at: { type: Date, default: null },
      by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      reason: { type: String, trim: true, maxlength: 200, default: "" },
    },

    // The worked-out payslip (see monthlyPayslip in src/utils/payroll.ts)
    payslip: { type: mongoose.Schema.Types.Mixed, default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

payRunItemSchema.index({ run: 1, user: 1 }, { unique: true });
payRunItemSchema.index({ school: 1, user: 1 });

export default defineModel("PayRunItem", payRunItemSchema);
