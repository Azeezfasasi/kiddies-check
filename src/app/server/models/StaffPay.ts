import mongoose from "mongoose";
import { defineModel } from "./defineModel";
import { allowanceSchema } from "./PayGrade";

const deductionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

/**
 * One staff member's pay set-up at a school. Only payroll managers (school leaders, bursars and
 * KiddiesCheck admins) can read it. The bank account number is kept for the bank payment file but
 * is never sent to the browser: the dashboard only gets its last four digits.
 */
const staffPaySchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    onPayroll: { type: Boolean, default: true },
    grade: { type: mongoose.Schema.Types.ObjectId, ref: "PayGrade", default: null },
    // Used when there's no grade
    basic: { type: Number, default: 0, min: 0 },
    // Extra allowances on top of the grade's (or all of them, without a grade)
    allowances: { type: [allowanceSchema], default: [] },
    // Regular monthly deductions: loan repayments, cooperative, etc.
    deductions: { type: [deductionSchema], default: [] },
    // Yearly rent, for PAYE rent relief
    annualRent: { type: Number, default: 0, min: 0 },
    // The school's deductions apply unless switched off for this person
    paye: { type: Boolean, default: true },
    pension: { type: Boolean, default: true },
    nhf: { type: Boolean, default: true },
    bank: {
      name: { type: String, trim: true, maxlength: 60, default: "" },
      accountNumber: { type: String, trim: true, default: "", select: false },
      accountLast4: { type: String, default: "" },
      accountName: { type: String, trim: true, maxlength: 100, default: "" },
    },
    pensionPin: { type: String, trim: true, maxlength: 30, default: "" },
    pfa: { type: String, trim: true, maxlength: 60, default: "" },
    taxId: { type: String, trim: true, maxlength: 30, default: "" },
    nhfNumber: { type: String, trim: true, maxlength: 30, default: "" },
    startDate: { type: Date, default: null },
    note: { type: String, trim: true, maxlength: 300, default: "" },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

staffPaySchema.index({ school: 1, user: 1 }, { unique: true });
staffPaySchema.index({ school: 1, grade: 1 });

export default defineModel("StaffPay", staffPaySchema);
