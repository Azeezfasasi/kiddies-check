import mongoose from "mongoose";
import { defineModel } from "./defineModel";
import { BLOOD_GROUPS, GENOTYPES, SEVERITIES } from "@/utils/health";

/**
 * A pupil's health record: allergies, conditions, medicines, emergency contacts and the family
 * doctor. One per pupil per school. When a pupil moves school, the record is copied to the new
 * school's pupil record (see lib/transfers.ts).
 *
 * Health information is sensitive personal data: views are logged, and log entries name the
 * fields that changed, never what they say.
 */
const allergySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    severity: { type: String, enum: SEVERITIES, default: "mild" },
    reaction: { type: String, trim: true, maxlength: 200, default: "" },
    action: { type: String, trim: true, maxlength: 300, default: "" },
  },
  { _id: false }
);

const conditionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    notes: { type: String, trim: true, maxlength: 300, default: "" },
    action: { type: String, trim: true, maxlength: 300, default: "" },
  },
  { _id: false }
);

const medicineSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    dose: { type: String, trim: true, maxlength: 60, default: "" },
    when: { type: String, trim: true, maxlength: 100, default: "" },
    // Kept or given at school (an inhaler, an EpiPen), not only at home
    atSchool: { type: Boolean, default: false },
    notes: { type: String, trim: true, maxlength: 200, default: "" },
  },
  { _id: false }
);

const contactSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    relationship: { type: String, trim: true, maxlength: 40, default: "" },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    canPickUp: { type: Boolean, default: false },
  },
  { _id: false }
);

const healthRecordSchema = new mongoose.Schema(
  {
    school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
    allergies: { type: [allergySchema], default: [] },
    conditions: { type: [conditionSchema], default: [] },
    medicines: { type: [medicineSchema], default: [] },
    bloodGroup: { type: String, enum: ["", ...BLOOD_GROUPS], default: "" },
    genotype: { type: String, enum: ["", ...GENOTYPES], default: "" },
    dietary: { type: String, trim: true, maxlength: 300, default: "" },
    contacts: { type: [contactSchema], default: [] },
    doctor: {
      name: { type: String, trim: true, maxlength: 60, default: "" },
      phone: { type: String, trim: true, maxlength: 20, default: "" },
      clinic: { type: String, trim: true, maxlength: 100, default: "" },
    },
    notes: { type: String, trim: true, maxlength: 1000, default: "" },
    // Set when someone confirms the record is still right
    reviewedAt: { type: Date, default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

healthRecordSchema.index({ school: 1, student: 1 }, { unique: true });

export default defineModel("HealthRecord", healthRecordSchema);
