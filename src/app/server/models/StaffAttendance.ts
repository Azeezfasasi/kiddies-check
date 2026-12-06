import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * One staff member's attendance for one school day (see src/app/server/lib/staffAttendance.ts).
 * A day with no record is "not signed in" (or absent once the day is over).
 */
const staffAttendanceSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // The school's local date, YYYY-MM-DD
    day: { type: String, required: true },
    status: { type: String, enum: ["present", "late", "away"], required: true },
    signInAt: Date,
    signOutAt: Date,
    minutesLate: { type: Number, default: 0 },
    // Away days
    awayReason: { type: String, enum: ["sick", "leave", "official", "other"] },
    note: { type: String, trim: true, maxlength: 300 },
    // Where the phone was when signing in/out (only when the school checks location)
    signInLocation: { lat: Number, lng: Number, accuracy: Number, distance: Number },
    signOutLocation: { lat: Number, lng: Number, accuracy: Number, distance: Number },
    // "self" when the staff member did it; "leader" when a school leader recorded or changed it
    source: { type: String, enum: ["self", "leader"], default: "self" },
    history: [
      {
        by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        at: { type: Date, default: Date.now },
        action: String,
        reason: String,
      },
    ],
  },
  { timestamps: true }
);

staffAttendanceSchema.index({ school: 1, user: 1, day: 1 }, { unique: true });
staffAttendanceSchema.index({ school: 1, day: 1 });

export default defineModel("StaffAttendance", staffAttendanceSchema);
