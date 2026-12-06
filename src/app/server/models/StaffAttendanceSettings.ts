import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/** A school's staff sign-in rules. Defaults live in src/app/server/lib/staffAttendance.ts. */
const staffAttendanceSettingsSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, unique: true, index: true },
    startTime: { type: String, default: "07:45" }, // HH:MM, school's local time
    graceMinutes: { type: Number, default: 15 },
    schoolDays: { type: [Number], default: [1, 2, 3, 4, 5] }, // 0 = Sunday
    timezone: { type: String, default: "Africa/Lagos" },
    locationCheck: {
      enabled: { type: Boolean, default: false },
      lat: Number,
      lng: Number,
      radius: { type: Number, default: 200 }, // metres
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default defineModel("StaffAttendanceSettings", staffAttendanceSettingsSchema);
