import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * Each webhook call from Meta, saved before it is processed. `hash` (of the raw body) is unique, so
 * a repeated delivery is recognised and ignored. Kept for 30 days.
 */
const whatsAppWebhookEventSchema = new mongoose.Schema({
  hash: { type: String, required: true, unique: true },
  receivedAt: { type: Date, default: Date.now },
  payload: { type: mongoose.Schema.Types.Mixed },
  fields: [String],
  processedAt: Date,
  error: String,
  /** Status updates for messages we couldn't match yet (the webhook beat our own save); retried later */
  unmatched: [{ _id: false, waMessageId: String, status: String, at: Date, errorCode: Number, errorMessage: String, category: String, billable: Boolean }],
});

whatsAppWebhookEventSchema.index({ receivedAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 });

export default defineModel("WhatsAppWebhookEvent", whatsAppWebhookEventSchema);
