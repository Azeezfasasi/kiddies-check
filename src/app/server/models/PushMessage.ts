import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * One phone notification to one device: the queue and the log.
 *
 * "accepted" means the push service (Google, Apple, Mozilla) took it. We can't know whether it was
 * delivered or seen, so it's never called "delivered". One per event per device (dedupeKey), so a
 * repeated event never sends twice.
 */
export const PUSH_STATUSES = ["queued", "sending", "accepted", "failed", "skipped", "cancelled", "removed"] as const;

const pushMessageSchema = new mongoose.Schema(
  {
    dedupeKey: { type: String, required: true, unique: true },
    kind: { type: String, required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", default: null },
    subscription: { type: mongoose.Schema.Types.ObjectId, ref: "PushSubscription" },
    /** The device's name at the time (the subscription may be removed later) */
    deviceLabel: String,
    /** The bell entry this notification belongs to */
    notification: { type: mongoose.Schema.Types.ObjectId, ref: "UserNotification" },
    payload: {
      title: String,
      body: String,
      url: String,
      tag: String,
    },
    status: { type: String, enum: PUSH_STATUSES, default: "queued" },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now },
    /** Not sent after this; the push service is also told to drop it then */
    expiresAt: Date,
    lockedAt: Date,
    acceptedAt: Date,
    skipReason: String,
    lastError: { statusCode: Number, message: String, at: Date },
  },
  { timestamps: true }
);

pushMessageSchema.index({ status: 1, nextAttemptAt: 1 });
pushMessageSchema.index({ user: 1, createdAt: -1 });
pushMessageSchema.index({ createdAt: -1 });

export default defineModel("PushMessage", pushMessageSchema);
