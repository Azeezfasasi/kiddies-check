import mongoose from "mongoose";
import { defineModel } from "./defineModel";

const optionSchema = new mongoose.Schema(
  {
    text: {
      type: String,
      required: [true, "Option text is required"],
      trim: true,
    },
    isCorrect: {
      type: Boolean,
      default: false,
    },
  },
  { _id: true }
);

const examQuestionSchema = new mongoose.Schema(
  {
    exam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Exam",
      required: true,
      index: true,
    },
    order: {
      type: Number,
      required: true,
      default: 0,
    },
    text: {
      type: String,
      required: [true, "Question text is required"],
      trim: true,
    },
    // Optional diagram shown with the question (Cloudinary URL)
    imageUrl: {
      type: String,
      default: null,
    },
    imagePublicId: {
      type: String,
      default: null,
      index: true,
    },
    // "theory": the student types an answer and a teacher marks it (no options)
    type: {
      type: String,
      enum: ["single-choice", "true-false", "theory"],
      default: "single-choice",
    },
    options: {
      type: [optionSchema],
      validate: {
        validator: function (options) {
          if (this.type === "theory") return options.length === 0;
          return options.length >= 2 && options.filter((o) => o.isCorrect).length === 1;
        },
        message: "A question needs at least two options with exactly one marked correct",
      },
    },
    marks: {
      type: Number,
      default: 1,
      min: 1,
    },
    // Theory questions: the model answer or points to look for. Only staff see it.
    markingGuide: {
      type: String,
      trim: true,
      default: "",
    },
    // Optional tags that also go to the question bank
    difficulty: {
      type: String,
      enum: ["easy", "medium", "hard", null],
      default: null,
    },
    topics: {
      type: [String],
      default: [],
    },
    // The question bank entry this question came from or was saved to
    bankItem: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "QuestionBankItem",
      default: null,
      index: true,
    },
  },
  { timestamps: true }
);

examQuestionSchema.index({ exam: 1, order: 1 });

export default defineModel("ExamQuestion", examQuestionSchema);
