import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/** One person's copy of a school message: their inbox entry and whether they have read it. */
const schoolMessageRecipientSchema = new mongoose.Schema(
  {
    message: { type: mongoose.Schema.Types.ObjectId, ref: "SchoolMessage", required: true },
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // The role they received it as (teacher, parent, ...)
    role: { type: String },
    readAt: { type: Date, default: null },
    emailed: { type: Boolean, default: false },
  },
  { timestamps: true }
);

schoolMessageRecipientSchema.index({ message: 1, user: 1 }, { unique: true });
schoolMessageRecipientSchema.index({ user: 1, createdAt: -1 });
schoolMessageRecipientSchema.index({ user: 1, readAt: 1 });

export default defineModel("SchoolMessageRecipient", schoolMessageRecipientSchema);
