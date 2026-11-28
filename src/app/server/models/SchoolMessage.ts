import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * A message a school sends to chosen roles (and optionally classes): PTA meeting notices,
 * announcements and so on. One-way: recipients read it in their inbox and by email.
 * Recipients are worked out when the message is sent (SchoolMessageRecipient).
 */
const schoolMessageSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, index: true },
    sender: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    senderRole: { type: String },
    subject: { type: String, required: true, trim: true, maxlength: 200 },
    // Sanitised HTML from the TipTap editor
    bodyHtml: { type: String, required: true },
    audience: {
      // teacher | learning-specialist | school-leader | parent | staff
      roles: { type: [String], default: [] },
      // Empty = the whole school; otherwise teachers/parents of these classes only
      classIds: { type: [mongoose.Schema.Types.ObjectId], ref: "Class", default: [] },
    },
    event: {
      date: { type: Date, default: null },
      time: { type: String, trim: true, default: "" },
      venue: { type: String, trim: true, default: "" },
    },
    attachments: [
      {
        url: { type: String, required: true },
        name: { type: String, trim: true },
        type: { type: String },
        size: { type: Number },
        publicId: { type: String },
      },
    ],
    // queued (send now) | scheduled | sending | sent | failed | cancelled
    status: {
      type: String,
      enum: ["queued", "scheduled", "sending", "sent", "failed", "cancelled"],
      default: "queued",
      index: true,
    },
    scheduledFor: { type: Date, default: null, index: true },
    sentAt: { type: Date, default: null },
    recipientCount: { type: Number, default: 0 },
    emailedCount: { type: Number, default: 0 },
    error: { type: String, default: "" },
  },
  { timestamps: true }
);

schoolMessageSchema.index({ status: 1, scheduledFor: 1 });
schoolMessageSchema.index({ school: 1, createdAt: -1 });

export default defineModel("SchoolMessage", schoolMessageSchema);
