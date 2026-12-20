import mongoose from "mongoose";
import { defineModel } from "./defineModel";

const replySchema = new mongoose.Schema({
  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  senderName: String,
  message: String,
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

const quoteSchema = new mongoose.Schema({
  name: String,
  email: String,
  phone: String,
  company: String,
  service: String,
  message: String,
  // "demo" for the school demo-request form; older requests have no type
  type: { type: String, default: "quote" },
  // Structured answers from the demo-request form (see src/utils/demoRequest.ts)
  demo: {
    role: String,
    whatsapp: Boolean,
    schoolLevels: [String],
    location: String,
    country: String,
    studentCount: String,
    teacherCount: String,
    interests: [String],
    currentSystem: String,
    demoFormat: String,
    preferredDate: String,
    preferredTime: String,
    referral: String,
  },
  status: {
    type: String,
    enum: ["pending", "in-progress", "completed", "replied", "closed"],
    default: "pending",
  },
  assignedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  replies: [replySchema],
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

// The dashboard bell counts and lists the newest requests waiting for a reply
quoteSchema.index({ status: 1, createdAt: -1 });

export default defineModel("Quote", quoteSchema);
