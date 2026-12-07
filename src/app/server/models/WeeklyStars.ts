import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * A school's teacher and student of the week, saved once per week so the picks stay the
 * same all week (see src/app/server/lib/weeklyStars.ts). The top three are kept so a
 * school leader can hide a pick and the next one shows instead.
 */
const pickSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    subtitle: { type: String, default: "" },
    classId: { type: String, default: null },
    score: { type: Number, default: 0 },
    reasons: { type: [{ label: String, value: String, _id: false }], default: [] },
  },
  { _id: false }
);

const weeklyStarsSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    weekStart: { type: String, required: true }, // Monday, YYYY-MM-DD
    weekEnd: { type: String, required: true },
    weekLabel: { type: String, default: "" },
    teachers: { type: [pickSchema], default: [] },
    students: { type: [pickSchema], default: [] },
    hidden: {
      teacher: { type: [String], default: [] },
      student: { type: [String], default: [] },
    },
    hiddenBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    celebrations: {
      type: [{ kind: { type: String, enum: ["teacher", "student"] }, user: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, _id: false }],
      default: [],
    },
    notifiedAt: { type: Date, default: null },
    notified: { teacher: { type: String, default: null }, student: { type: String, default: null } },
  },
  { timestamps: true }
);

weeklyStarsSchema.index({ school: 1, weekStart: 1 }, { unique: true });

export default defineModel("WeeklyStars", weeklyStarsSchema);
