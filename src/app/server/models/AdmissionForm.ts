import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * A school's online application form: its web address, whether it's taking applications, the
 * welcome text and the questions. Made with the default questions the first time the school's
 * Admissions page is opened.
 */
const admissionFormSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, unique: true },
    /** kiddiescheck.com/apply/<slug> */
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    isOpen: { type: Boolean, default: true },
    intro: { type: String, default: "" },
    closedMessage: { type: String, default: "" },
    /** Classes families can apply for. Empty: every active class. */
    classIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Class" }],
    questions: [
      {
        _id: false,
        id: String,
        builtIn: String,
        label: String,
        help: String,
        type: { type: String },
        required: Boolean,
        enabled: Boolean,
        options: [String],
        section: String,
      },
    ],
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default defineModel("AdmissionForm", admissionFormSchema);
