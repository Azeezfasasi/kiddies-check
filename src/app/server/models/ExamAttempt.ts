import mongoose from "mongoose";
import { defineModel } from "./defineModel";

const answerSchema = new mongoose.Schema(
  {
    question: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ExamQuestion",
      required: true,
    },
    selectedOptionId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    // Theory questions: what the student typed, and the teacher's marking
    text: { type: String, default: null },
    marksAwarded: { type: Number, default: null },
    feedback: { type: String, default: "" },
    markedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    markedAt: { type: Date, default: null },
  },
  { _id: false }
);

const examAttemptSchema = new mongoose.Schema(
  {
    exam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Exam",
      required: true,
      index: true,
    },
    school: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "School",
      required: true,
      index: true,
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    answers: {
      type: [answerSchema],
      default: [],
    },
    // This student's order, fixed when they start so it stays the same if they reload.
    // Absent on attempts started before shuffling existed: they keep the exam's order.
    shuffle: {
      seed: { type: Number, default: null },
      questions: { type: Boolean, default: false },
      options: { type: Boolean, default: false },
    },
    startedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    submittedAt: Date,
    autoSubmitted: {
      type: Boolean,
      default: false,
    },
    score: {
      type: Number,
      default: null,
    },
    maxScore: {
      type: Number,
      default: 0,
    },
    // Exams with theory: the parts of the score. While theory is being marked the attempt is
    // "submitted" (awaiting marking); it becomes "graded" when every answer has a mark.
    objectiveScore: { type: Number, default: null },
    objectiveMax: { type: Number, default: null },
    theoryScore: { type: Number, default: null },
    theoryMax: { type: Number, default: null },
    markedAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ["in-progress", "submitted", "graded"],
      default: "in-progress",
      index: true,
    },
  },
  { timestamps: true }
);

// One attempt per student per exam
examAttemptSchema.index({ exam: 1, student: 1 }, { unique: true });

export default defineModel("ExamAttempt", examAttemptSchema);
