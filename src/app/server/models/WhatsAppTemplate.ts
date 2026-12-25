import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * What Meta last told us about a message template. A paused, disabled or recategorised template
 * is not used (alerts fall back to email) until Meta approves it again as Utility.
 */
const whatsAppTemplateSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    language: { type: String, default: "" },
    status: String, // APPROVED, PAUSED, DISABLED, ...
    category: String, // UTILITY, MARKETING, ...
    paused: { type: Boolean, default: false },
    pausedReason: String,
    lastEventAt: Date,
  },
  { timestamps: true }
);

whatsAppTemplateSchema.index({ name: 1, language: 1 }, { unique: true });

export default defineModel("WhatsAppTemplate", whatsAppTemplateSchema);
