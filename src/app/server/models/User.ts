import mongoose, { type HydratedDocument, type InferSchemaType } from "mongoose";
import { defineModel } from "./defineModel";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { ALL_ROLES, hasAllSchoolAccess, isPlatformRole } from "@/utils/roles";
import { normalizePhone } from "@/utils/phone";

const userSchema = new mongoose.Schema(
  {
    // Basic Info
    firstName: {
      type: String,
      required: [true, "First name is required"],
      trim: true,
      minlength: [2, "First name must be at least 2 characters"],
    },
    lastName: {
      type: String,
      required: [true, "Last name is required"],
      trim: true,
      minlength: [2, "Last name must be at least 2 characters"],
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      validate: {
        validator: function (email) {
          return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
        },
        message: "Invalid email address",
      },
      index: true,
    },
    phone: {
      type: String,
      trim: true,
    },
    // A picture URL (Cloudinary). Left out of queries unless asked for ("+avatar" or naming it in a
    // field list): auth loads the user on nearly every request, and older avatars were stored here as
    // large base64 images (see scripts/migrate-base64-images.mjs).
    avatar: {
      type: String,
      default: null,
      select: false,
    },
    company: {
      type: String,
      trim: true,
    },
    department: {
      type: String,
      trim: true,
    },
    position: {
      type: String,
      trim: true,
    },

    // School Onboarding process
    schoolName: { type: String, trim: true }, // Legacy field, use schoolId
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'School',
      index: true,
    },
    // The school a self-registered teacher or parent asked to join. It only becomes
    // schoolId (with an active membership) once an admin approves the registration.
    requestedSchoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'School',
    },
    // Multi-school access for admins (learning specialists belong to a single school)
    managedSchools: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'School',
      default: [],
      index: true,
    },
    location: { type: String, trim: true },
    model: { type: String, trim: true },
    numberOfTeachers: { type: Number },
    numberOfStudents: { type: Number },
    schoolLogo: { type: String, trim: true },
    schoolType: {
      type: String,
      enum: ['my-childs-school', 'home-school'],
      description: 'Type of school (My Child\'s School or Home School)',
    },

    // Authentication
    password: {
      type: String,
      required: [true, "Password is required"],
      minlength: [6, "Password must be at least 6 characters"],
      select: false,
    },
    passwordChangedAt: Date,
    passwordResetToken: {
      type: String,
      select: false,
    },
    passwordResetExpires: Date,

    // Authorization
    role: {
      type: String,
      enum: ALL_ROLES,
      default: "teacher",
    },
    permissions: [
      {
        type: String,
        enum: [
          "create_blog",
          "edit_blog",
          "delete_blog",
          "view_users",
          "manage_users",
          "manage_quotes",
          "manage_contacts",
          "view_reports",
          "admin_panel",
        ],
      },
    ],

    // Status
    isActive: {
      type: Boolean,
      default: true,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerificationToken: {
      type: String,
      select: false,
    },
    emailVerificationExpires: Date,

    // Account Details
    lastLogin: Date,
    loginAttempts: {
      type: Number,
      default: 0,
    },
    lockUntil: Date,
    accountStatus: {
      type: String,
      enum: ["active", "suspended", "deleted"],
      default: "active",
    },

    // Registration Approval Workflow
    approvalStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
    approvedAt: Date,
    approvedBy: mongoose.Schema.Types.ObjectId,
    rejectionReason: String,
    
    // OTP for email verification during registration
    registrationOTP: {
      type: String,
      select: false,
    },
    registrationOTPExpires: Date,
    registrationOTPAttempts: {
      type: Number,
      default: 0,
    },
    registrationOTPVerified: {
      type: Boolean,
      default: false,
    },

    // WhatsApp alerts (parents). The number comes from `phone` (kept as typed) and is
    // recalculated whenever it changes. Consent counts only for the number it was given for.
    whatsapp: {
      phone: String, // international format, e.g. +2348012345678; empty when invalid
      phoneOriginal: String,
      phoneStatus: { type: String, enum: ["valid", "invalid", "missing"] },
      phoneIssue: String,
      phoneCheckedAt: Date,
      consent: {
        status: { type: String, enum: ["none", "granted", "withdrawn"] },
        phone: String, // the number the consent was given for
        at: Date,
        source: { type: String, enum: ["registration", "profile", "staff", "stop-reply", "start-reply"] },
        wording: String, // exactly what the parent was shown
        wordingVersion: String,
        recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        method: { type: String, enum: ["in-person", "paper-form", "phone-call", "other"] }, // staff-recorded only
        note: String,
        school: { type: mongoose.Schema.Types.ObjectId, ref: "School" }, // the school whose staff recorded it
      },
      // Which alerts they want: missing means yes, false means they turned it off
      alerts: {
        absence: Boolean,
        fees: Boolean,
        results: Boolean,
        cbt: Boolean,
      },
      waUserId: String, // WhatsApp's own user id, from webhooks (some users have no phone in webhooks)
    },

    // Phone notifications (web push). Devices are in PushSubscription; this is what they want.
    push: {
      enabled: Boolean, // false: no phone notifications at all (the bell still shows them)
      // Which alerts they want: missing means yes, false means they turned it off (keys in utils/push)
      alerts: { type: mongoose.Schema.Types.Mixed, default: undefined },
    },

    // Metadata
    createdAt: {
      type: Date,
      default: Date.now,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
    },
    createdBy: mongoose.Schema.Types.ObjectId,
    updatedBy: mongoose.Schema.Types.ObjectId,
    notes: String,
  },
  { timestamps: true }
);

// Index for frequently queried fields
userSchema.index({ role: 1 });
userSchema.index({ isActive: 1 });
// Dashboard counts of active users by role
userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ createdAt: -1 });
// managedSchools already has index: true in field definition

// Parents with a WhatsApp number on file, by number (STOP replies and the delivery log)
userSchema.index({ "whatsapp.phone": 1 }, { sparse: true });

// The WhatsApp number in international format, whenever the phone number is set or changed
userSchema.pre("save", function (next) {
  if (this.isNew || this.isModified("phone")) {
    const check = normalizePhone(this.phone);
    this.set("whatsapp.phone", check.e164 || undefined);
    this.set("whatsapp.phoneOriginal", check.original || undefined);
    this.set("whatsapp.phoneStatus", check.status);
    this.set("whatsapp.phoneIssue", check.issue || undefined);
    this.set("whatsapp.phoneCheckedAt", new Date());
  }
  next();
});

// Hash password before saving
userSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();

  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);

    if (!this.isNew) {
      this.passwordChangedAt = new Date(Date.now() - 1000);
    }

    next();
  } catch (error) {
    next(error);
  }
});

// Method to compare password
userSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

// Method to check if password changed after JWT was issued
userSchema.methods.changedPasswordAfter = function (JWTTimestamp) {
  if (this.passwordChangedAt) {
    const changedTimestamp = Math.floor(this.passwordChangedAt.getTime() / 1000);
    return JWTTimestamp < changedTimestamp;
  }
  return false;
};

// Method to generate password reset token
userSchema.methods.getPasswordResetToken = function () {
  const resetToken = crypto.randomBytes(32).toString("hex");

  this.passwordResetToken = crypto
    .createHash("sha256")
    .update(resetToken)
    .digest("hex");

  this.passwordResetExpires = Date.now() + 30 * 60 * 1000;

  return resetToken;
};

// Method to generate email verification token
userSchema.methods.getEmailVerificationToken = function () {
  const verificationToken = crypto.randomBytes(32).toString("hex");

  this.emailVerificationToken = crypto
    .createHash("sha256")
    .update(verificationToken)
    .digest("hex");

  this.emailVerificationExpires = Date.now() + 24 * 60 * 60 * 1000;

  return verificationToken;
};

// Method to generate registration OTP
userSchema.methods.generateRegistrationOTP = function () {
  const OTP = Math.floor(100000 + Math.random() * 900000).toString(); // 6-digit OTP
  
  this.registrationOTP = crypto
    .createHash("sha256")
    .update(OTP)
    .digest("hex");

  this.registrationOTPExpires = Date.now() + 10 * 60 * 1000; // 10 minutes
  this.registrationOTPAttempts = 0;
  this.registrationOTPVerified = false;

  return OTP;
};

// Method to verify registration OTP
userSchema.methods.verifyRegistrationOTP = function (otp) {
  const hashedOTP = crypto
    .createHash("sha256")
    .update(otp)
    .digest("hex");

  if (this.registrationOTP !== hashedOTP) {
    this.registrationOTPAttempts += 1;
    return false;
  }

  if (this.registrationOTPExpires < Date.now()) {
    return false;
  }

  this.registrationOTPVerified = true;
  this.registrationOTP = undefined;
  this.registrationOTPExpires = undefined;
  this.registrationOTPAttempts = 0;

  return true;
};

// Method to check if account is locked
userSchema.methods.isAccountLocked = function () {
  return this.lockUntil && this.lockUntil > Date.now();
};

// Too many wrong passwords in a row lock the account for a short while
const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

// Method to increment login attempts
userSchema.methods.incLoginAttempts = async function () {
  if (this.lockUntil && this.lockUntil < Date.now()) {
    return await this.updateOne({
      $set: { loginAttempts: 1 },
      $unset: { lockUntil: 1 },
    });
  }

  const updates: mongoose.UpdateQuery<unknown> = { $inc: { loginAttempts: 1 } };

  if (this.loginAttempts + 1 >= MAX_LOGIN_ATTEMPTS && !this.isAccountLocked()) {
    updates.$set = { lockUntil: Date.now() + LOCK_MINUTES * 60 * 1000 };
  }

  return await this.updateOne(updates);
};

// Method to reset login attempts
userSchema.methods.resetLoginAttempts = async function () {
  return await this.updateOne({
    $set: { loginAttempts: 0 },
    $unset: { lockUntil: 1 },
  });
};

// Method to get user public profile
userSchema.methods.getPublicProfile = function () {
  const userObject = this.toObject();
  delete userObject.password;
  delete userObject.passwordResetToken;
  delete userObject.passwordResetExpires;
  delete userObject.emailVerificationToken;
  delete userObject.emailVerificationExpires;
  return userObject;
};

// Static method to find by email
userSchema.statics.findByEmail = function (email) {
  return this.findOne({ email: email.toLowerCase() });
};

// Static method to find by role
userSchema.statics.findByRole = function (role) {
  return this.find({ role });
};

// Method to check if user can access a school
userSchema.methods.canAccessSchool = function (schoolId) {
  // Platform support roles work across every school
  if (isPlatformRole(this.role) && hasAllSchoolAccess(this.role)) return true;
  // Admins can access schools in managedSchools
  if (this.role === 'admin') {
    return this.managedSchools.some(id => id.toString() === schoolId.toString());
  }
  // Other users can only access their own school
  return this.schoolId && this.schoolId.toString() === schoolId.toString();
};

// Method to get all accessible schools
userSchema.methods.getAccessibleSchools = async function () {
  if (isPlatformRole(this.role) && hasAllSchoolAccess(this.role)) {
    return (await mongoose.model("School").find({}).select("_id")).map((s) => s._id);
  }
  if (this.role === 'admin') {
    return this.managedSchools;
  }
  // Return primary school only
  return this.schoolId ? [this.schoolId] : [];
};

/** Plain field shape of a User (as returned by `.lean()`). */
export type UserFields = InferSchemaType<typeof userSchema>;

/** Instance methods attached via `userSchema.methods` above. */
export interface UserMethods {
  matchPassword(enteredPassword: string): Promise<boolean>;
  changedPasswordAfter(JWTTimestamp: number): boolean;
  getPasswordResetToken(): string;
  getEmailVerificationToken(): string;
  generateRegistrationOTP(): string;
  verifyRegistrationOTP(otp: string): boolean;
  isAccountLocked(): boolean;
  incLoginAttempts(): Promise<mongoose.UpdateWriteOpResult>;
  resetLoginAttempts(): Promise<mongoose.UpdateWriteOpResult>;
  getPublicProfile(): Record<string, unknown>;
  canAccessSchool(schoolId: { toString(): string }): boolean;
  getAccessibleSchools(): Promise<mongoose.Types.ObjectId[]>;
}

/** A loaded User document (as returned by `findById` etc.). */
export type UserDocument = HydratedDocument<UserFields, UserMethods>;

/** Statics attached via `userSchema.statics` above. */
export interface UserModel extends mongoose.Model<UserFields, Record<string, never>, UserMethods> {
  findByEmail(email: string): mongoose.Query<UserDocument | null, UserDocument>;
  findByRole(role: string): mongoose.Query<UserDocument[], UserDocument>;
}

// The cast only adds the method/static types above; the model itself is
// registered exactly as before.
export default defineModel("User", userSchema) as unknown as UserModel;
