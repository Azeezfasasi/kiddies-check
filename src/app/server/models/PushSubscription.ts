import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * One browser that can receive phone notifications (web push), linked to the person signed in on
 * it. The endpoint is unique: if someone else signs in on that browser, it moves to them. Removed
 * on logout, when the account is switched off or deleted, and when the push service says it's gone.
 */
const pushSubscriptionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    endpoint: { type: String, required: true, unique: true },
    keys: {
      p256dh: { type: String, required: true },
      auth: { type: String, required: true },
    },
    /** e.g. "Chrome on Android" */
    label: { type: String, default: "Device" },
    userAgent: { type: String, maxlength: 400 },
    lastSeenAt: { type: Date, default: Date.now },
    /** Failures in a row (reset when the push service accepts one) */
    failures: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export default defineModel("PushSubscription", pushSubscriptionSchema);
