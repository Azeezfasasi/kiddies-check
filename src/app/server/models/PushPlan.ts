import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * A daily push job that has finished, so the queue runner doesn't do it again: e.g.
 * "fees:2026-12-28" (today's fee reminders) or "signin:<school>:2026-12-28" (that school's
 * sign-in reminders). Each notification also has its own key, so a job that runs twice still
 * tells nobody twice. Removed after a week.
 */
const pushPlanSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    result: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true }
);

pushPlanSchema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 86_400 });

export default defineModel("PushPlan", pushPlanSchema);
