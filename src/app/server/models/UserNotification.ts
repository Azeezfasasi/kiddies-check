import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * One entry under a person's bell. Every phone notification also has one of these, so nothing is
 * only on the lock screen. Short, safe text only (no scores, amounts or message text), the same
 * as the phone shows.
 *
 * keys: the events in this entry. One event never makes two entries (unique per person). Several
 * events with the same group (for example new messages) are combined into one unread entry.
 */
const userNotificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", default: null },
    kind: { type: String, required: true },
    keys: { type: [String], default: [] },
    group: { type: String, default: null },
    count: { type: Number, default: 1 },
    title: { type: String, required: true },
    body: { type: String, default: "" },
    url: { type: String, default: "/dashboard" },
    readAt: { type: Date, default: null },
    /** When the newest event in this entry happened (combining moves it to the top again) */
    lastAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

userNotificationSchema.index({ user: 1, keys: 1 }, { unique: true });
userNotificationSchema.index({ user: 1, lastAt: -1 });
userNotificationSchema.index({ user: 1, readAt: 1, group: 1 });
// Old entries go after 180 days
userNotificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 86_400 });

export default defineModel("UserNotification", userNotificationSchema);
