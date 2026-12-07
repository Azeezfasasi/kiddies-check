import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * School of the week across every school, for KiddiesCheck admins and platform staff.
 * Saved once per week (the top three), like WeeklyStars is per school.
 */
const pickSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    subtitle: { type: String, default: "" },
    score: { type: Number, default: 0 },
    reasons: { type: [{ label: String, value: String, _id: false }], default: [] },
  },
  { _id: false }
);

const weeklyNetworkStarsSchema = new mongoose.Schema(
  {
    weekStart: { type: String, required: true, unique: true },
    weekEnd: { type: String, required: true },
    weekLabel: { type: String, default: "" },
    schools: { type: [pickSchema], default: [] },
  },
  { timestamps: true }
);

export default defineModel("WeeklyNetworkStars", weeklyNetworkStarsSchema);
