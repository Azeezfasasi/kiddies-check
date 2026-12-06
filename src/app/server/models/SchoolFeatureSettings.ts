import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * Which features KiddiesCheck has switched to view-only or off for a school.
 * A feature with no entry is on. An entry with an `until` date stops applying after that date.
 */
const featureSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    level: { type: String, enum: ["on", "read-only", "off"], required: true },
    reason: { type: String, trim: true, maxlength: 300, default: "" },
    until: { type: Date, default: null },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    changedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const historySchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    from: { type: String },
    to: { type: String, required: true },
    reason: { type: String, default: "" },
    until: { type: Date, default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const schoolFeatureSettingsSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, unique: true },
    features: { type: [featureSchema], default: [] },
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true }
);

export default defineModel("SchoolFeatureSettings", schoolFeatureSettingsSchema);
