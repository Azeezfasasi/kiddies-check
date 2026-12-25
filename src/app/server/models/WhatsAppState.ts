import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/** WhatsApp sending status for the whole platform (one document, key "global"). */
const whatsAppStateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    /** Platform admin's emergency stop: nothing is sent while this is on */
    emergencyStop: { type: Boolean, default: false },
    emergencyStopBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    emergencyStopAt: Date,
    /** The last access-token problem; cleared by the next successful send or connection check */
    authError: { message: String, at: Date },
    /** Months ("2026-12") when platform admins were told free replies passed 800, and hit the 950 stop */
    repliesWarnedFor: String,
    repliesStoppedFor: String,
    lastRunAt: Date,
    lastRun: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true }
);

export default defineModel("WhatsAppState", whatsAppStateSchema);
