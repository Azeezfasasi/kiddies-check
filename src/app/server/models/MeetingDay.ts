import mongoose from "mongoose";
import { defineModel } from "./defineModel";
import { DAY_STATUSES, FORMATS } from "@/utils/meetings";

/**
 * A parent–teacher meeting day (PTA meeting, open day...). Created by a school leader or
 * learning specialist as a draft, then published: parents of children in the chosen classes are
 * told, and can book while booking is open. Times are wall-clock times at the school.
 */
const blockSchema = new mongoose.Schema({ start: { type: String, required: true }, end: { type: String, required: true } }, { _id: false });

/** One teacher's own settings for the day: times they're not free, and their meeting link */
const teacherSettingSchema = new mongoose.Schema(
  {
    teacher: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    blocked: { type: [blockSchema], default: [] },
    onlineLink: { type: String, trim: true, maxlength: 300, default: "" },
    /** Not taking part this time (parents can't book them) */
    away: { type: Boolean, default: false },
  },
  { _id: false }
);

const meetingDaySchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 1000, default: "" },
    date: { type: String, required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    slotMinutes: { type: Number, required: true, min: 5, max: 60 },
    gapMinutes: { type: Number, default: 0, min: 0, max: 30 },
    format: { type: String, enum: FORMATS, default: "in-person" },
    location: { type: String, trim: true, maxlength: 200, default: "" },
    onlineLink: { type: String, trim: true, maxlength: 300, default: "" },
    /** Empty: every class */
    classes: [{ type: mongoose.Schema.Types.ObjectId, ref: "Class" }],
    teacherMode: { type: String, enum: ["all", "chosen"], default: "all" },
    teachers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    teacherSettings: { type: [teacherSettingSchema], default: [] },
    bookingOpensAt: { type: Date, required: true },
    bookingClosesAt: { type: Date, required: true },
    status: { type: String, enum: DAY_STATUSES, default: "draft" },
    publishedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    /** "pending": booking opens after publishing, and parents are told again when it does */
    openAnnounce: { type: String, enum: ["none", "pending", "sent"], default: "none" },
    /** The evening-before reminders have gone (parents and teachers) */
    dayBeforeSentAt: { type: Date, default: null },
    /** Last time a leader reminded families who hadn't booked */
    nudgedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

meetingDaySchema.index({ school: 1, date: -1 });
// The reminder runner looks for published days coming up, and days whose booking has just opened
meetingDaySchema.index({ status: 1, date: 1 });
meetingDaySchema.index({ openAnnounce: 1, bookingOpensAt: 1 });

export default defineModel("MeetingDay", meetingDaySchema);
