import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/** Phone notification sending status for the whole platform (one document, key "global"). */
const pushStateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    /** Platform admin's emergency stop: no phone notification is sent while this is on */
    emergencyStop: { type: Boolean, default: false },
    emergencyStopBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    emergencyStopAt: Date,
    lastRunAt: Date,
    lastRun: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true }
);

export default defineModel("PushState", pushStateSchema);
