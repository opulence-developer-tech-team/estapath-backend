import mongoose, { Schema } from "mongoose";
import { GOOGLE_LIMITS } from "./constants";
import { GooglePage, GoogleSignInStage } from "./enum";
import { IGoogleSignIn } from "./interface";

// One trip to Google and back (19 §D2). Platform-level, so no tenant plugin:
// it exists before anybody knows which organisation, if any. The browser
// holds the handle in a cookie; only its fingerprint is here. MongoDB clears
// each one when it expires; the app never removes any.
const googleSignInSchema = new Schema<IGoogleSignIn>(
  {
    stage: { type: String, enum: Object.values(GoogleSignInStage), required: true },
    handleHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    state: { type: String, maxlength: 100 },
    nonce: { type: String, maxlength: 100 },
    codeVerifier: { type: String, maxlength: 128 },
    returnTo: { type: String, maxlength: 2000 },
    page: { type: String, enum: Object.values(GooglePage) },
    sub: { type: String, maxlength: GOOGLE_LIMITS.subject },
    email: { type: String, maxlength: 254 },
    firstName: { type: String, maxlength: GOOGLE_LIMITS.name },
    lastName: { type: String, maxlength: GOOGLE_LIMITS.name },
    companyName: { type: String, maxlength: 120 },
    // Joining from Settings: who, and the sign-in they started it from.
    joinUserId: { type: Schema.Types.ObjectId, ref: "User" },
    joinSessionId: { type: Schema.Types.ObjectId, ref: "Session" },
    joining: { type: Boolean },
    usedAt: { type: Date },
    // Finished, and as whom: the same finish sent again signs them in again, while
    // that sign-in is still live: signing out closes this door too.
    finishedUserId: { type: Schema.Types.ObjectId, ref: "User" },
    finishedSessionId: { type: Schema.Types.ObjectId, ref: "Session" },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// The return, and the finishing page.
googleSignInSchema.index({ handleHash: 1 }, { unique: true });
googleSignInSchema.index({ expiresAt: 1 }, { name: "google_sign_in_ttl", expireAfterSeconds: 0 });

export const GoogleSignIn = mongoose.model<IGoogleSignIn>("GoogleSignIn", googleSignInSchema);
