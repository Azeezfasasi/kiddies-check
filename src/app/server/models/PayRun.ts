import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * One month's payroll at a school. A draft can be changed; approving locks it. Until someone in it is marked
 * paid it can be reopened with a reason. Totals are kept up to date from its items.
 */
const payRunSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    period: { type: String, required: true }, // "2026-06"
    status: { type: String, enum: ["draft", "approved"], default: "draft" },
    // The school's rules when the run was started or refreshed, so later changes don't alter it
    settings: { type: mongoose.Schema.Types.Mixed, required: true },
    workingDays: { type: Number, required: true },
    payDate: { type: String, default: "" }, // "2026-06-25"
    totals: {
      people: { type: Number, default: 0 },
      gross: { type: Number, default: 0 },
      net: { type: Number, default: 0 },
      paye: { type: Number, default: 0 },
      pension: { type: Number, default: 0 },
      employerPension: { type: Number, default: 0 },
      nhf: { type: Number, default: 0 },
      employerCost: { type: Number, default: 0 },
    },
    note: { type: String, trim: true, maxlength: 300, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    refreshedAt: { type: Date, default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    // Set once everyone included is marked paid. Once anyone is paid, the run can't be reopened.
    paidAt: { type: Date, default: null },
    // What the school recorded paying to the government and pension companies for this month
    remittances: {
      type: {
        paye: { at: Date, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, reference: { type: String, trim: true, maxlength: 80 }, _id: false },
        pension: { at: Date, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, reference: { type: String, trim: true, maxlength: 80 }, _id: false },
        nhf: { at: Date, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, reference: { type: String, trim: true, maxlength: 80 }, _id: false },
        _id: false,
      },
      default: {},
    },
    // Everyone who started, refreshed or changed this payroll while it was a draft (for "someone else must approve")
    preparedBy: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }], default: [] },
    // Each time an approved run was reopened, and why
    reopened: {
      type: [
        {
          by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
          at: Date,
          reason: { type: String, trim: true, maxlength: 300 },
          _id: false,
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

payRunSchema.index({ school: 1, period: 1 }, { unique: true });

export default defineModel("PayRun", payRunSchema);
