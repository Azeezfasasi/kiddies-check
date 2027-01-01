import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * One browser (web push) or phone app (Expo push) that can receive phone notifications, linked to
 * the person signed in on it. The endpoint is unique: if someone else signs in on that device, it
 * moves to them. Removed on logout, when the account is switched off or deleted, and when the push
 * service says it's gone. For the app, the endpoint is its Expo push token and there are no keys.
 */
/** Browsers need both keys; the app has none. */
function isBrowser(this: { type?: string }) {
  return this.type !== "app";
}

const pushSubscriptionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    /** Missing on devices saved before the app existed: those are browsers */
    type: { type: String, enum: ["web", "app"], default: "web" },
    endpoint: { type: String, required: true, unique: true },
    keys: {
      p256dh: { type: String, required: isBrowser },
      auth: { type: String, required: isBrowser },
    },
    /** The app only */
    platform: { type: String, enum: ["android", "ios"] },
    /** e.g. "Chrome on Android", "KiddiesCheck app on iPhone" */
    label: { type: String, default: "Device" },
    userAgent: { type: String, maxlength: 400 },
    lastSeenAt: { type: Date, default: Date.now },
    /** Failures in a row (reset when the push service accepts one) */
    failures: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export default defineModel("PushSubscription", pushSubscriptionSchema);
