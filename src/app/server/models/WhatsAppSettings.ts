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
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default defineModel("WhatsAppSettings", whatsAppSettingsSchema);
