import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * What the school setup checklist can't work out from live data (one per school):
 *  - "Mark as reviewed" for settings pages that were never saved, with who and when;
 *  - leaders who hid the dashboard card, and until when (the full page stays available).
 * Every other checklist status is calculated from live records and is never stored.
 */
const reviewSchema = new mongoose.Schema(
  {
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    at: { type: Date, required: true },
  },
  { _id: false }
);

const schoolSetupStateSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, unique: true },
    reviews: {
      "report-card-settings": { type: reviewSchema, default: undefined },
      "staff-sign-in": { type: reviewSchema, default: undefined },
    },
    cardHidden: {
      type: [
        new mongoose.Schema(
          {
            user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
            until: { type: Date, required: true },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

export default defineModel("SchoolSetupState", schoolSetupStateSchema);
