import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * A reusable CBT question in a school's question bank (see src/app/server/lib/questionBank.ts).
 * Exams keep their own copies (ExamQuestion), linked back here through ExamQuestion.bankItem,
 * so editing a bank question never changes an exam students have already taken.
 */
const optionSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true },
    isCorrect: { type: Boolean, default: false },
  },
  { _id: false }
);

const questionBankItemSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, index: true },
    subject: { type: mongoose.Schema.Types.ObjectId, ref: "Subject", default: null },
    class: { type: mongoose.Schema.Types.ObjectId, ref: "Class", default: null },
    term: { type: String, trim: true, default: "" },
    academicYear: { type: String, trim: true, default: "" },

    text: { type: String, required: true, trim: true },
    imageUrl: { type: String, default: null },
    imagePublicId: { type: String, default: null, index: true },
    type: { type: String, enum: ["single-choice", "true-false", "theory"], default: "single-choice" },
    options: {
      type: [optionSchema],
      validate: {
        validator: function (this: { type?: string }, options: { isCorrect: boolean }[]) {
          if (this.type === "theory") return options.length === 0;
          return options.length >= 2 && options.filter((o) => o.isCorrect).length === 1;
        },
        message: "A question needs at least two options with exactly one marked correct",
      },
    },
    marks: { type: Number, default: 1, min: 1 },
    // Theory questions: the model answer or points to look for
    markingGuide: { type: String, trim: true, default: "" },
    difficulty: { type: String, enum: ["easy", "medium", "hard", null], default: null },
    topics: { type: [String], default: [] },

    // Same question text, options and answer → same fingerprint, so a school never stores a question twice
    fingerprint: { type: String, required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    sourceExam: { type: mongoose.Schema.Types.ObjectId, ref: "Exam", default: null },
    usedIn: { type: [mongoose.Schema.Types.ObjectId], ref: "Exam", default: [] },
    archived: { type: Boolean, default: false },
    archivedAt: { type: Date, default: null },
    archivedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

questionBankItemSchema.index({ school: 1, fingerprint: 1 }, { unique: true });
questionBankItemSchema.index({ school: 1, archived: 1, subject: 1, createdAt: -1 });
questionBankItemSchema.index({ school: 1, topics: 1 });

export default defineModel("QuestionBankItem", questionBankItemSchema);
