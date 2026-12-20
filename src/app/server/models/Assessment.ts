import mongoose from "mongoose";
import { defineModel } from "./defineModel";

const assessmentSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    subject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subject",
      required: true,
      index: true,
    },
    class: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Class",
      required: true,
      index: true,
    },
    school: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "School",
      required: true,
      index: true,
    },
    week: {
      type: Number,
      required: true,
    },
    year: {
      type: Number,
      required: true,
    },
    date: {
      type: Date,
      required: true,
    },
    score: {
      type: Number,
      required: [true, "Score is required"],
      min: 0,
      max: 100,
    },
    maxScore: {
      type: Number,
      default: 100,
    },
    percentage: {
      type: Number,
      default: function () {
        return ((this.score / this.maxScore) * 100).toFixed(2);
      },
    },
    // From the school's grading scale (WAEC by default), so any grade name is allowed
    gradeLevel: {
      type: String,
      trim: true,
      maxlength: 6,
    },
    remarks: String,
    assessmentType: {
      type: String,
      enum: ["assignment", "classwork", "test", "project", "participation", "exam"],
      default: "assignment",
    },
    teacher: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    // Set for CBT results so a corrected answer key can re-grade this record
    examAttempt: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ExamAttempt",
      index: true,
      sparse: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

// Compound indexes for school isolation and efficient queries
assessmentSchema.index({ school: 1, student: 1 });
assessmentSchema.index({ school: 1, subject: 1 });
assessmentSchema.index({ school: 1, class: 1 });
assessmentSchema.index({ school: 1, student: 1, subject: 1 });
assessmentSchema.index({ school: 1, week: 1, year: 1 });
assessmentSchema.index({ date: 1 });
// Dashboard performance chart: a school's assessments for a year
assessmentSchema.index({ school: 1, year: 1 });

export default defineModel("Assessment", assessmentSchema);
