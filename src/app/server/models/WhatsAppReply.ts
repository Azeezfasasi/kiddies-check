import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * A free WhatsApp reply to a parent who messaged Kiddies Check (one per incoming message, so a
 * repeated webhook never gets a second reply). Only the first 100 characters of what the parent
 * typed are kept, and records are removed after 6 months.
 */
const whatsAppReplySchema = new mongoose.Schema(
  {
    /** Meta's id of the parent's message: unique, so each message is answered once */
    inboundId: { type: String, required: true, unique: true },
    phone: { type: String, required: true }, // +234...
    parent: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    /** What they asked for: menu, attendance, fees, results, contact, start, or unmatched/opted-out/not-enabled */
    intent: { type: String, required: true },
    inboundText: { type: String, maxlength: 100 },
    receivedAt: Date,

    status: { type: String, enum: ["sent", "delivered", "read", "failed", "unknown", "skipped"], required: true },
    skipReason: String,
    waMessageId: String,
    sentAt: Date,
    deliveredAt: Date,
    readAt: Date,
    lastError: { code: Number, kind: String, message: String },
  },
  { timestamps: true }
);

whatsAppReplySchema.index({ waMessageId: 1 }, { unique: true, sparse: true });
// Replies per number today, and free replies this month
whatsAppReplySchema.index({ phone: 1, sentAt: -1 });
whatsAppReplySchema.index({ sentAt: -1 });
whatsAppReplySchema.index({ createdAt: 1 }, { expireAfterSeconds: 183 * 86_400 });

export default defineModel("WhatsAppReply", whatsAppReplySchema);
