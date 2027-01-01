import mongoose, { Schema } from "mongoose";
import { IUser } from "./interface";
import { Permission, Role, UserStatus } from "./enum";
import { tenantPlugin } from "../plugins/tenant";

const userSchema = new Schema<IUser>(
  {
    firstName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    lastName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    // Globally unique (Q13): one user belongs to one organisation.
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    phoneE164: {
      type: String,
      match: /^\+[1-9]\d{6,14}$/,
    },
    // Missing for a person who came by Google and hasn't set one (19 §D6).
    passwordHash: {
      type: String,
      select: false,
    },
    role: {
      type: String,
      enum: Object.values(Role),
      required: true,
    },
    // Ignored for owner_admin, who has every permission.
    permissions: {
      type: [{ type: String, enum: Object.values(Permission) }],
      default: [],
      validate: { validator: (value: Permission[]) => value.length <= 10, message: "Too many permissions." },
    },
    status: {
      type: String,
      enum: Object.values(UserStatus),
      required: true,
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerificationOtpHash: { type: String, select: false },
    emailVerificationOtpExpiration: { type: Date, select: false },
    emailVerificationAttempts: { type: Number, default: 0, select: false },
    // The code that verified the email, and when (A1, 14 December 2026): the
    // same code sent again soon after (the first answer never arrived)
    // signs the person in instead of saying "already verified".
    emailVerifiedCodeHash: { type: String, select: false },
    emailVerifiedAt: { type: Date, select: false },
    // The browser that signed up, while the email isn't verified and for a
    // lost answer just after: the fingerprint of its cookie (19 §D9).
    signUpBrowserHash: { type: String, select: false },
    // Somebody signed up again with this account's email. It opens nothing:
    // that password only gets "verify your email", as it would if the email
    // had no account, so nobody can tell. Counts for 7 days.
    signUpAgain: {
      type: new Schema({ passwordHash: { type: String, required: true }, browserHash: { type: String, required: true }, at: { type: Date, required: true } }, { _id: false }),
      select: false,
    },
    // The last email that told its owner so: one in 30 seconds, like codes.
    accountNoticeSentAt: { type: Date },
    passwordResetOtpHash: { type: String, select: false },
    passwordResetOtpExpiration: { type: Date, select: false },
    passwordResetAttempts: { type: Number, default: 0, select: false },
    // 30-second resend cooldown for every code we email.
    lastOtpSentAt: { type: Date },
    lastLoginAt: { type: Date },
    // The Google account joined to this one (19 §D). `googleSub` is Google's
    // own id for it: never sent to a browser, never logged.
    googleSub: { type: String, maxlength: 255, select: false },
    googleEmail: { type: String, lowercase: true, trim: true, maxlength: 254 },
    googleJoinedAt: { type: Date },
    // This person hid the setup checklist on their own Home (19 §B).
    checklistHiddenAt: { type: Date },
    // An invited sales rep who hasn't seen the tour yet (19 §C).
    tourWaiting: { type: Boolean },
    invitedBy: { type: Schema.Types.ObjectId, ref: "User" },
    deactivatedAt: { type: Date },
    deactivatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

userSchema.plugin(tenantPlugin);

// Login, sign-up and invitation checks (one email, one account everywhere).
userSchema.index({ email: 1 }, { unique: true });
// One person per Google account.
userSchema.index({ googleSub: 1 }, { unique: true, partialFilterExpression: { googleSub: { $exists: true } } });
// Daily clean-up of unverified sign-ups (status + age).
userSchema.index({ status: 1, createdAt: 1 });
// Team list, round-robin assignment, last-owner check.
userSchema.index({ organizationId: 1, status: 1, role: 1 });

export const User = mongoose.model<IUser>("User", userSchema);
