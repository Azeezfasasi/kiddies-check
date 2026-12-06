import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/** Marks that a school's existing exam questions have been loaded into its question bank. */
const questionBankMetaSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, unique: true },
    backfilledAt: { type: Date, default: null },
    loaded: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export default defineModel("QuestionBankMeta", questionBankMetaSchema);
