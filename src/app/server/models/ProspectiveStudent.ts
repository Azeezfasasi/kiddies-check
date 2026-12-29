import mongoose from "mongoose";
import { defineModel } from "./defineModel";

/**
 * An application for a place at a school. It comes from the school's online application form
 * (source "online") or from a parent adding a child when they sign up (source "signup").
 * The collection keeps its old name; the dashboard calls it Admissions.
 */

const fileSchema = new mongoose.Schema(
  {
    // Kept in Cloudinary's private storage: only the school's staff can open it, through a link that expires
    publicId: String,
    resourceType: String,
    format: String,
    bytes: Number,
    contentType: String,
    uploadedAt: Date,
  },
  { _id: false }
);

const prospectiveStudentSchema = new mongoose.Schema(
  {
    firstName: {
      type: String,
      required: [true, "First name is required"],
      trim: true,
    },
    lastName: {
      type: String,
      required: [true, "Last name is required"],
      trim: true,
    },
    dateOfBirth: Date,
    gender: {
      type: String,
      enum: ["male", "female", "other"],
    },
    enrollmentNo: String, // Will be generated when approved
    picture: String, // Cloudinary URL
    phone: String,
    email: String,

    // Class information
    gradeLevel: String,
    className: String,
    classId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Class",
    },
    currentSchool: String,

    // School information
    school: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "School",
      required: true,
      index: true,
    },
    schoolType: {
      type: String,
      enum: ['my-childs-school', 'home-school', ''],
      default: '',
    },

    source: { type: String, enum: ["signup", "online"], default: "signup" },
    /** Quoted by the family and the school: "KC-7K3QX2" */
    reference: String,
    /** SHA-256 of the family's private progress link. The link itself is only in their emails. */
    trackTokenHash: { type: String, select: false },
    /** The same link, encrypted with a server key, so every email to the family can carry it */
    trackTokenEnc: { type: String, select: false },
    linkSentAt: Date,

    // Parent information (who submitted the registration)
    // An online application has no account yet
    registeredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    parentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    parentName: String,
    parentEmail: { type: String, lowercase: true, trim: true },
    parentPhone: String,
    relationship: String,
    homeAddress: String,

    /** The school's own questions, with the wording the family saw */
    answers: [
      {
        _id: false,
        questionId: String,
        label: String,
        type: { type: String },
        value: mongoose.Schema.Types.Mixed,
      },
    ],
    documents: {
      birthCertificate: fileSchema,
      photo: fileSchema,
    },
    uploads: { type: Number, default: 0 },

    // Status tracking
    status: {
      type: String,
      // pending / approved / rejected are from before online admissions; they're moved to the new steps
      enum: ["applied", "interview", "interviewed", "waiting", "admitted", "enrolled", "not-admitted", "withdrawn", "pending", "approved", "rejected"],
      default: "applied",
      index: true,
    },
    statusAt: Date,
    /** The booked interview (kept after it, for the record) */
    interview: {
      at: Date,
      date: String,
      time: String,
      minutes: Number,
      place: String,
      note: String,
    },
    /** The offer of a place */
    offer: { note: String, replyBy: String, at: Date },
    waitingNote: String,
    withdrawnBy: { type: String, enum: ["family", "school"] },
    withdrawnNote: String,
    /** Private notes for the school's admissions staff; families never see these */
    staffNotes: [
      {
        text: String,
        at: { type: Date, default: Date.now },
        by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      },
    ],
    history: [
      {
        _id: false,
        status: String,
        at: { type: Date, default: Date.now },
        by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        note: String,
      },
    ],
    approvalNotes: String,
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    approvedAt: Date,
    rejectionReason: String,
    rejectedAt: Date,

    // When approved, link to actual student
    approvedStudentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
    },

    /** One-way hash of the sender's network address, to limit how many applications one device sends */
    ipHash: { type: String, select: false },

    createdAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

// Indexes
prospectiveStudentSchema.index({ school: 1, status: 1 });
prospectiveStudentSchema.index({ registeredBy: 1, school: 1 });
prospectiveStudentSchema.index({ createdAt: -1 });
prospectiveStudentSchema.index({ firstName: 1, lastName: 1, school: 1 });
prospectiveStudentSchema.index({ trackTokenHash: 1 }, { unique: true, sparse: true });
prospectiveStudentSchema.index({ reference: 1 }, { unique: true, sparse: true });
prospectiveStudentSchema.index({ school: 1, parentEmail: 1, createdAt: -1 });
prospectiveStudentSchema.index({ ipHash: 1, createdAt: -1 }, { sparse: true });

export default defineModel("ProspectiveStudent", prospectiveStudentSchema);
