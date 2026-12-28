import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * One booked meeting: a parent (or the school, for them) and one teacher, about one child, at
 * one slot of a meeting day. Cancelled bookings are kept (status "cancelled") so the history
 * shows; the unique indexes only count booked ones:
 *   - a teacher's slot can be booked once
 *   - a child meets each teacher once per day
 *   - a parent can't be in two meetings at the same time
 * Once a meeting is recorded (attended or not, or notes written) it can't be moved or cancelled.
 */
const meetingBookingSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    day: { type: mongoose.Schema.Types.ObjectId, ref: "MeetingDay", required: true },
    teacher: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    /** The slot's start, "HH:MM" at the school */
    time: { type: String, required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
    /** The child's parent account, told about the booking */
    parent: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    format: { type: String, enum: ["in-person", "online"], default: "in-person" },
    note: { type: String, trim: true, maxlength: 300, default: "" },
    status: { type: String, enum: ["booked", "cancelled"], default: "booked" },
    bookedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    /** The hour-before reminder went for this time (a moved meeting is reminded again) */
    hourRemindedFor: { type: String, default: "" },
    /** After the meeting: whether the family came (the teacher, or a leader or learning specialist) */
    outcome: { type: String, enum: ["", "attended", "no-show"], default: "" },
    outcomeAt: { type: Date, default: null },
    outcomeBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    /** The teacher's notes: seen by the parent, school leaders and learning specialists */
    teacherNotes: { type: String, maxlength: 2000, default: "" },
    notesAt: { type: Date, default: null },
    notesEditedAt: { type: Date, default: null },
    /** The parent was told about the notes (once, the first time they're written) */
    notesToldAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const booked = { partialFilterExpression: { status: "booked" } };
meetingBookingSchema.index({ day: 1, teacher: 1, time: 1 }, { unique: true, ...booked });
meetingBookingSchema.index({ day: 1, teacher: 1, student: 1 }, { unique: true, ...booked });
meetingBookingSchema.index({ day: 1, parent: 1, time: 1 }, { unique: true, partialFilterExpression: { status: "booked", parent: { $type: "objectId" } } });
meetingBookingSchema.index({ parent: 1, status: 1 });
meetingBookingSchema.index({ day: 1, status: 1, time: 1 });

export default defineModel("MeetingBooking", meetingBookingSchema);
