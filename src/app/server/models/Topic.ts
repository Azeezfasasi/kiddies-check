import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * A topic in a school's subject (see src/app/server/lib/topics.ts), shared by assessments
 * (Assessment.topics holds Topic ids) and CBT questions (which keep topic names, kept in step
 * when a topic is renamed or merged).
 */
const topicSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    subject: { type: mongoose.Schema.Types.ObjectId, ref: "Subject", required: true },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    // Lower-case name with single spaces: "Fractions" and "fractions " share one topic
    key: { type: String, required: true },
    // Optional: only these classes use the topic (empty = every class taking the subject)
    classes: [{ type: mongoose.Schema.Types.ObjectId, ref: "Class" }],
    archived: { type: Boolean, default: false },
    // Names of topics merged into this one, so typing an old name finds this topic
    aliasKeys: { type: [String], default: [] },
    // Set on a topic that was merged into another (it is archived and no longer used)
    mergedInto: { type: mongoose.Schema.Types.ObjectId, ref: "Topic", default: null },
    source: { type: String, enum: ["manual", "cbt", "migration"], default: "manual" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

// One topic per name in a subject
topicSchema.index({ school: 1, subject: 1, key: 1 }, { unique: true });
topicSchema.index({ school: 1, subject: 1, aliasKeys: 1 });
// The picker and the leaders' list: a school's live topics by subject and name
topicSchema.index({ school: 1, archived: 1, subject: 1, name: 1 });

export default defineModel("Topic", topicSchema);
