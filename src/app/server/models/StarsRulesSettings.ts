import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * The stars of the week rules (one set for every school). Each save adds a version that
 * applies from the Monday of the week it was saved in, so weeks already picked keep the
 * rules they were picked with. The rules themselves are validated by utils/starsRules.ts.
 */
const versionSchema = new mongoose.Schema(
  {
    effectiveFrom: { type: String, required: true }, // Monday, YYYY-MM-DD
    rules: { type: mongoose.Schema.Types.Mixed, required: true },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const starsRulesSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: "global", unique: true },
    versions: { type: [versionSchema], default: [] },
  },
  { timestamps: true }
);

export default defineModel("StarsRulesSettings", starsRulesSettingsSchema);
