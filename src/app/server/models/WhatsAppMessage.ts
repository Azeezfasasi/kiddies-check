import mongoose from "mongoose";
import { defineModel } from "./defineModel";
import { MESSAGE_STATUSES } from "@/utils/whatsappDelivery";

/**
 * One WhatsApp alert to one number: the queue and the delivery log in one place.
 * `dedupeKey` is unique, so the same alert can never be queued twice (e.g. "results:<card>:<parent>").
 */
const whatsAppMessageSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", default: null },
    parent: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    students: [{ type: mongoose.Schema.Types.ObjectId, ref: "Student" }],
    phone: { type: String, required: true }, // +234...
    kind: { type: String, enum: ["absence", "fees", "results", "cbt", "test"], required: true },
    template: {
      name: { type: String, required: true },
      language: { type: String, required: true },
    },
    bodyParams: [String],
    buttonParam: String,
    dedupeKey: { type: String, required: true, unique: true },

    status: { type: String, enum: MESSAGE_STATUSES, default: "queued" },
    skipReason: String,
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now },
    /** After this, the alert is no longer worth sending (e.g. an absence alert after the school day) */
    expiresAt: Date,
    lockedAt: Date,

    waMessageId: String,
    lastError: { code: Number, kind: String, message: String, at: Date },
    sentAt: Date,
    deliveredAt: Date,
    readAt: Date,
    failedAt: Date,
    statusAt: Date,
    category: { type: String, default: "utility" },
    billable: Boolean,
    /** Estimated cost in naira, recorded when sent (0 if Meta says it wasn't charged) */
    estimatedCost: Number,

    related: { kind: String, id: String },
    /** Alerts in the same group for the same number go as one message (brothers and sisters) */
    group: String,
    /** Sent together with this message instead of on its own */
    combinedInto: { type: mongoose.Schema.Types.ObjectId, ref: "WhatsAppMessage" },
    /** When the email fallback went (WhatsApp failed or the template was paused) */
    fallbackAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

whatsAppMessageSchema.index({ waMessageId: 1 }, { unique: true, sparse: true });
whatsAppMessageSchema.index({ status: 1, nextAttemptAt: 1 });
whatsAppMessageSchema.index({ school: 1, createdAt: -1 });
whatsAppMessageSchema.index({ phone: 1, sentAt: -1 });
whatsAppMessageSchema.index({ sentAt: -1 });
// A school's messages this month (limits and cost)
whatsAppMessageSchema.index({ school: 1, sentAt: -1 });
// "Was this child sent a fee reminder this week?"
whatsAppMessageSchema.index({ kind: 1, students: 1, sentAt: -1 });
whatsAppMessageSchema.index({ status: 1, phone: 1, kind: 1, group: 1 });

export default defineModel("WhatsAppMessage", whatsAppMessageSchema);
