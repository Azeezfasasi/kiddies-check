import mongoose, { type HydratedDocument, type InferSchemaType } from "mongoose";
import { defineModel } from "./defineModel";

const studentSchema = new mongoose.Schema(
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
    email: {
      type: String,
      lowercase: true,
      sparse: true,
    },
    enrollmentNo: {
      type: String,
      sparse: true,
    },
    dateOfBirth: Date,
    gender: {
      type: String,
      enum: ["male", "female", "other"],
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
    guardian: {
      name: String,
      phone: String,
      // Matched (case-insensitively) to the parent's account to link the child automatically
      email: { type: String, trim: true, lowercase: true },
      relationship: String,
    },
    address: {
      street: String,
      city: String,
      state: String,
      zipCode: String,
    },
    phone: String,
    medicalInfo: String,
    picture: String,
    schoolType: {
      type: String,
      enum: ['my-childs-school', 'home-school', ''],
      default: '',
      description: 'Type of school (My Child\'s School or Home School)',
    },
    qrCode: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    admissionDate: Date,
    // Moved to another school by a platform admin: this record stays with the old school
    // (inactive, history intact) and points to the new record
    transferredOut: {
      type: new mongoose.Schema(
        {
          school: { type: mongoose.Schema.Types.ObjectId, ref: "School" },
          student: { type: mongoose.Schema.Types.ObjectId, ref: "Student" },
          at: Date,
          transfer: { type: mongoose.Schema.Types.ObjectId, ref: "Transfer" },
        },
        { _id: false }
      ),
      default: undefined,
    },
    // Came from another school: points back to the old record, whose published report cards
    // and summaries the new school can read (not edit)
    transferredIn: {
      type: new mongoose.Schema(
        {
          school: { type: mongoose.Schema.Types.ObjectId, ref: "School" },
          student: { type: mongoose.Schema.Types.ObjectId, ref: "Student" },
          at: Date,
          transfer: { type: mongoose.Schema.Types.ObjectId, ref: "Transfer" },
        },
        { _id: false }
      ),
      default: undefined,
    },
    // Parent assignment
    parent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    parentAssignedAt: Date,
    parentAssignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    // Notebook images
    notebookImages: [
      {
        _id: mongoose.Schema.Types.ObjectId,
        url: String,
        publicId: String, // Cloudinary public ID
        caption: String,
        uploadedAt: {
          type: Date,
          default: Date.now,
        },
        uploadedBy: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },
      },
    ],
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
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

// Compound index for school + class isolation
studentSchema.index({ school: 1, class: 1 });
studentSchema.index({ school: 1, firstName: 1, lastName: 1 });
studentSchema.index({ school: 1, isActive: 1 });
studentSchema.index({ school: 1, parent: 1 }); // Combined for efficient queries
// Children waiting for a parent with this email (see lib/parentLinking.ts)
studentSchema.index({ "guardian.email": 1 }, { sparse: true, collation: { locale: "en", strength: 2 } });
// Compound unique index for enrollment number per school
studentSchema.index({ school: 1, enrollmentNo: 1 }, { unique: true, sparse: true });

/** Plain field shape of a Student (as returned by `.lean()`). */
export type StudentFields = InferSchemaType<typeof studentSchema>;
/** A loaded Student document (as returned by `findById` etc.). */
export type StudentDocument = HydratedDocument<StudentFields>;

export default defineModel("Student", studentSchema);
