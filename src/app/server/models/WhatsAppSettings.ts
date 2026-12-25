import mongoose from "mongoose";
import { defineModel } from "./defineModel";

const alertSchema = new mongoose.Schema({ on: { type: Boolean, default: false } }, { _id: false });

/**
 * A school's WhatsApp alert settings. Everything is off until a school leader turns it on.
 * No document means the defaults (all off).
 */
const whatsAppSettingsSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, unique: true },
    enabled: { type: Boolean, default: false },
    alerts: {
      absence: { type: alertSchema, default: () => ({}) },
      fees: { type: alertSchema, default: () => ({}) },
      results: { type: alertSchema, default: () => ({}) },
      cbt: { type: alertSchema, default: () => ({}) },
    },
    // Fee reminder days relative to the due date, e.g. [-7, 0, 7]
    feeOffsets: { type: [Number], default: () => [-7, 0, 7] },
    // The Lagos day this school's fee reminders were last planned ("2027-01-12"); cleared on save
    feesPlannedOn: String,
    // Messages per month for this school, set by a platform admin (empty: the platform default)
    monthlyLimit: { type: Number, min: 0 },
    // The month ("2027-01") the 80% warning and the "limit reached" notice were sent, so each goes once
    limitWarnedFor: String,
    limitReachedFor: String,
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default defineModel("WhatsAppSettings", whatsAppSettingsSchema);
