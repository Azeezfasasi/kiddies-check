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
    // Out of maxScore (up to 1000); the routes check score <= maxScore
    score: {
      type: Number,
      required: [true, "Score is required"],
      min: 0,
    },
    maxScore: {
      type: Number,
      default: 100,
    },
    percentage: {
      type: Number,
      // Upserts (class score sheets) set it themselves; there `this` is not a document
      default: function () {
        if (!this || typeof this.score !== "number") return undefined;
        return ((this.score / (this.maxScore || 100)) * 100).toFixed(2);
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
    // Who recorded it, and who last changed it
    teacher: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    // Optional topics (Topic ids). Older records have none and stay valid without them.
    topics: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Topic" }],
      default: undefined,
    },
    // Optional name, e.g. "Week 3 test" (set by class score sheets)
    title: {
      type: String,
      trim: true,
      maxlength: 80,
    },
    // The class score sheet this score was entered on (scores of one sheet are saved and edited together)
    scoreSheet: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ScoreSheet",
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
// School setup checklist: has the school recorded anything this term?
assessmentSchema.index({ school: 1, date: 1 });
// A class's scores in a subject over time (score sheets, topic results)
assessmentSchema.index({ school: 1, class: 1, subject: 1, date: 1 });
// One score per student per score sheet: a retried save can't add a second
assessmentSchema.index({ scoreSheet: 1, student: 1 }, { unique: true, partialFilterExpression: { scoreSheet: { $exists: true } } });
// Topic results for a student (and a topic's linked records, e.g. when merging topics)
assessmentSchema.index({ school: 1, student: 1, topics: 1 });
// Dashboard performance chart: a school's assessments for a year
assessmentSchema.index({ school: 1, year: 1 });

export default defineModel("Assessment", assessmentSchema);
