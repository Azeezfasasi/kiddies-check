import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * Which report card sections and fields a school uses, per card type. Shape and defaults
 * are defined in src/utils/reportCardConfig.ts (anything missing counts as on).
 */
const reportCardSettingsSchema = new mongoose.Schema(
  {
    school: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "School",
      required: true,
      unique: true,
      index: true,
    },
    nursery: { type: mongoose.Schema.Types.Mixed, default: null },
    primary: { type: mongoose.Schema.Types.Mixed, default: null },
    secondary: { type: mongoose.Schema.Types.Mixed, default: null },
    // Head teacher's sign-off printed on published cards (see src/utils/reportCardSignoff.ts)
    signoff: { type: mongoose.Schema.Types.Mixed, default: null },
    // "Leaders approve report cards": teachers submit, and leaders or learning specialists approve
    // (which shows the card to parents) or send it back with a reason. Only a school leader changes it.
    requireApproval: { type: Boolean, default: false },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  { timestamps: true }
);

export default defineModel("ReportCardSettings", reportCardSettingsSchema);
