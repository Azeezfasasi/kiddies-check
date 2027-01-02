import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/** A school's payroll rules. Defaults live in src/utils/payroll.ts (DEFAULT_PAYROLL_SETTINGS). */
const payrollSettingsSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, unique: true },
    payDay: { type: Number, default: 25 },
    paye: {
      enabled: { type: Boolean, default: false },
      minimumWage: { type: Number, default: 70000 },
    },
    pension: {
      enabled: { type: Boolean, default: false },
      employeeRate: { type: Number, default: 8 },
      employerRate: { type: Number, default: 10 },
    },
    nhf: {
      enabled: { type: Boolean, default: false },
      rate: { type: Number, default: 2.5 },
    },
    // Where the school has both a leader and a bursar: whoever prepared a payroll can't also approve it
    separateApproval: { type: Boolean, default: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default defineModel("PayrollSettings", payrollSettingsSchema);
