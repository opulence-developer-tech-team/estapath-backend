import { ClientSession, PipelineStage, Types } from "mongoose";
import { User } from "./entity";
import { Permission, Role, UserStatus } from "./enum";
import { ICreateUserInput, IFirstStepsInput, IPublicUser, ISessionPrincipal, ISetOtpInput, ISignUpAgain, IUser, IUserWithOrganization } from "./interface";
import config from "../config";
import { UnscopedReason } from "../utils/enum";
import { authUtil } from "../utils/auth";
import { IOtpFields } from "../auth/interface";
import { Organization } from "../organization/entity";
import { IOrganization } from "../organization/interface";
import { Session } from "../session/entity";
import { SessionPrincipalType } from "../session/enum";

const OTP_FIELDS =
  "+emailVerificationOtpHash +emailVerificationOtpExpiration +emailVerificationAttempts +passwordResetOtpHash +passwordResetOtpExpiration +passwordResetAttempts";

// Aggregations don't apply select: false, so they leave these out by hand.
const HIDDEN_FIELDS = [
  "passwordHash",
  "emailVerificationOtpHash",
  "emailVerificationOtpExpiration",
  "emailVerificationAttempts",
  "emailVerifiedCodeHash",
  "emailVerifiedAt",
  "signUpBrowserHash",
  "signUpAgain",
  "passwordResetOtpHash",
  "passwordResetOtpExpiration",
  "passwordResetAttempts",
  "googleSub",
];

const hidden = (keep: string[] = []): PipelineStage.Project => ({
  $project: Object.fromEntries(HIDDEN_FIELDS.filter((field) => !keep.includes(field)).map((field) => [field, 0])),
});

// The user's organisation, joined in the same round trip (organisations are
// not a tenant collection).
const withOrganization: PipelineStage.Lookup = {
  $lookup: { from: Organization.collection.collectionName, localField: "organizationId", foreignField: "_id", as: "organizationRows" },
};

interface IJoinedUserRow extends Record<string, unknown> {
  organizationRows: Record<string, unknown>[];
  sessionRows?: Record<string, unknown>[];
}

// Turns an aggregation row back into real documents, so later saves work.
const hydrateJoined = (row: IJoinedUserRow): IUserWithOrganization => {
  const { organizationRows, sessionRows: _sessionRows, ...userFields } = row;
  return {
    user: User.hydrate(userFields) as IUser,
    organization: organizationRows[0] ? (Organization.hydrate(organizationRows[0]) as IOrganization) : null,
  };
};

class UserService {
  public async createUser(input: ICreateUserInput, session?: ClientSession) {
    const [user] = await User.create([input], { session });
    return user;
  }

  // ── Unscoped lookups (07 §1a): each one is the only use of its reason ──

  public async emailExists(email: string, session?: ClientSession) {
    const found = await User.exists({ email })
      .setOptions({ unscoped: UnscopedReason.EmailUniquenessCheck })
      .session(session ?? null);
    return Boolean(found);
  }

  // Has this email a finished account, of any kind? A sign-up nobody finished
  // is none (19 §D9): it can't stand in the way of an invitation.
  public async hasAccount(email: string) {
    const found = await User.exists({ email, $or: [{ emailVerified: true }, { status: { $ne: UserStatus.PendingVerification } }] }).setOptions({ unscoped: UnscopedReason.EmailUniquenessCheck });
    return Boolean(found);
  }

  // Who has this email, for the person accepting its invitation.
  public async findForInvitation(email: string, session: ClientSession) {
    return User.findOne({ email }).setOptions({ unscoped: UnscopedReason.EmailUniquenessCheck }).session(session);
  }

  // Who has this email, for a new sign-up with it.
  public async findForSignUp(email: string) {
    return User.findOne({ email })
      .select(`+passwordHash ${OTP_FIELDS}`)
      .setOptions({ unscoped: UnscopedReason.EmailUniquenessCheck });
  }

  // The account with its password hash and organisation, in one round trip.
  public async findForLogin(email: string): Promise<IUserWithOrganization | null> {
    const [row] = await User.aggregate<IJoinedUserRow>([{ $match: { email } }, { $limit: 1 }, hidden(["passwordHash", "signUpBrowserHash", "signUpAgain"]), withOrganization]).option({
      unscoped: UnscopedReason.LoginByEmail,
    });
    return row ? hydrateJoined(row) : null;
  }

  // Whoever has this Google account, and whoever has this email: one person
  // or two (19 §D4). Each side has its own index.
  public async findForGoogle(googleSub: string, email: string, session?: ClientSession): Promise<IUserWithOrganization[]> {
    const rows = await User.aggregate<IJoinedUserRow>([{ $match: { $or: [{ googleSub }, { email }] } }, { $limit: 2 }, hidden(["googleSub", "passwordHash"]), withOrganization])
      .option({ unscoped: UnscopedReason.GoogleSignIn })
      .session(session ?? null);
    return rows.map(hydrateJoined);
  }

  public async findForEmailVerification(email: string) {
    return User.findOne({ email }).select(`+signUpAgain ${OTP_FIELDS}`).setOptions({ unscoped: UnscopedReason.EmailVerificationLookup });
  }

  public async findForPasswordReset(email: string) {
    return User.findOne({ email }).select(`+passwordHash ${OTP_FIELDS}`).setOptions({ unscoped: UnscopedReason.PasswordResetLookup });
  }

  // Unverified sign-ups older than the cut-off, across organisations (daily job).
  public async findExpiredUnverified(olderThan: Date, limit: number) {
    return User.find({ status: UserStatus.PendingVerification, emailVerified: false, createdAt: { $lte: olderThan } })
      .sort({ createdAt: 1 })
      .limit(limit)
      .setOptions({ unscoped: UnscopedReason.SchedulerSweep });
  }

  /**
   * Every signed-in request (isAuth) and refresh: the user, their
   * organisation and, when a session id is given, whether that session is
   * still live. One round trip instead of three (P2-FIX).
   */
  public async loadSessionPrincipal(userId: Types.ObjectId | string, sessionId?: Types.ObjectId | string): Promise<ISessionPrincipal | null> {
    if (!Types.ObjectId.isValid(userId) || (sessionId !== undefined && !Types.ObjectId.isValid(sessionId))) return null;
    const principalId = new Types.ObjectId(userId);

    const pipeline: PipelineStage[] = [{ $match: { _id: principalId } }, hidden(), withOrganization];
    if (sessionId !== undefined) {
      pipeline.push({
        $lookup: {
          from: Session.collection.collectionName,
          pipeline: [
            {
              $match: {
                _id: new Types.ObjectId(sessionId),
                principalId,
                principalType: SessionPrincipalType.User,
                revokedAt: { $exists: false },
                expiresAt: { $gt: new Date() },
              },
            },
            { $project: { _id: 1 } },
          ],
          as: "sessionRows",
        },
      });
    }

    const [row] = await User.aggregate<IJoinedUserRow>(pipeline).option({ unscoped: UnscopedReason.SessionPrincipalLoad });
    if (!row) return null;
    const sessionLive = sessionId === undefined || (row.sessionRows?.length ?? 0) > 0;
    return { ...hydrateJoined(row), sessionLive };
  }

  public async countUsersByOrganization(organizationIds: Types.ObjectId[]) {
    return User.aggregate<{ _id: Types.ObjectId; users: number }>([
      { $match: { organizationId: { $in: organizationIds } } },
      { $group: { _id: "$organizationId", users: { $sum: 1 } } },
    ]).option({ unscoped: UnscopedReason.PlatformAdminListing });
  }

  // ── Scoped to the organisation in the request context ──

  public async findById(id: Types.ObjectId | string, session?: ClientSession) {
    return User.findById(id).session(session ?? null);
  }

  // Names for the activity log (this organisation's people only).
  public async namesByIds(ids: Types.ObjectId[]) {
    if (ids.length === 0) return new Map<string, string>();
    const users = await User.find({ _id: { $in: ids } }).select("firstName lastName").lean();
    return new Map(users.map((user) => [String(user._id), `${user.firstName} ${user.lastName}`.trim()]));
  }

  // Scoped: removes a sign-up nobody finished. The condition is in the same
  // step: one that was verified a moment ago stays (19 §D2).
  public async deleteUnfinished(id: Types.ObjectId, session: ClientSession): Promise<boolean> {
    const { deletedCount } = await User.deleteOne({ _id: id, status: UserStatus.PendingVerification, emailVerified: false }, { session });
    return deletedCount === 1;
  }

  public async countUsers(session?: ClientSession) {
    return User.countDocuments().session(session ?? null);
  }

  public async listTeam() {
    return User.find().sort({ role: 1, firstName: 1 }).lean();
  }

  public async countActiveOwners(session?: ClientSession) {
    return User.countDocuments({ role: Role.OwnerAdmin, status: UserStatus.Active }).session(session ?? null);
  }

  // Google is for Owners and Admins: losing the role takes it off, and being
  // made Owner again doesn't bring it back (19 §D4, 6a). `user` needn't have
  // the hidden id loaded: taking it away doesn't read it.
  public async setRole(user: IUser, role: Role, session: ClientSession) {
    const takesGoogleOff = role !== Role.OwnerAdmin && Boolean(user.googleJoinedAt);
    user.role = role;
    await user.save({ session });
    if (takesGoogleOff) await this.takeGoogleOff(user, session);
    return takesGoogleOff;
  }

  // An active Owner who has no Google account yet, or null. Somebody else
  // having this Google account is refused by the database (a duplicate key).
  public async joinGoogle(id: Types.ObjectId, { sub, email }: { sub: string; email: string }, session: ClientSession, only: { passwordHash?: string; lastLoginAt?: Date } = {}) {
    const { passwordHash, lastLoginAt } = only;
    return User.findOneAndUpdate(
      { _id: id, role: Role.OwnerAdmin, status: UserStatus.Active, emailVerified: true, googleSub: { $exists: false }, ...(passwordHash && { passwordHash }) },
      { $set: { googleSub: sub, googleEmail: email, googleJoinedAt: new Date(), ...(lastLoginAt && { lastLoginAt }) } },
      { returnDocument: "after", session }
    );
  }

  // The signed-in person with their password's hash, which no other read of
  // them has.
  public async findOwnWithPassword(id: Types.ObjectId) {
    return User.findById(id).select(`+passwordHash ${OTP_FIELDS}`);
  }

  // The first password of somebody who came by Google. Only the first: null
  // when there is one by now.
  public async setFirstPassword(id: Types.ObjectId, passwordHash: string, session: ClientSession) {
    return User.findOneAndUpdate(
      { _id: id, passwordHash: { $exists: false } },
      { $set: { passwordHash }, $unset: { passwordResetOtpHash: 1, passwordResetOtpExpiration: 1, signUpAgain: 1 } },
      { returnDocument: "after", session }
    );
  }

  public async takeGoogleOff(user: IUser, session: ClientSession) {
    await User.updateOne({ _id: user._id }, { $unset: { googleSub: 1, googleEmail: 1, googleJoinedAt: 1 } }, { session });
  }

  public async setPermissions(user: IUser, permissions: Permission[], session: ClientSession) {
    user.permissions = [...new Set(permissions)];
    return user.save({ session });
  }

  public async setStatus(user: IUser, status: UserStatus, actorId: Types.ObjectId, session: ClientSession) {
    user.status = status;
    if (status === UserStatus.Deactivated) {
      user.deactivatedAt = new Date();
      user.deactivatedBy = actorId;
    } else {
      user.deactivatedAt = undefined;
      user.deactivatedBy = undefined;
    }
    return user.save({ session });
  }

  // By id, not through the document: a newer sign-up may have replaced the
  // person a moment ago, and then there is nobody to give the code to.
  public async setEmailVerificationOtp({ _id }: Pick<IUser, "_id">, { otpHash, expiration }: ISetOtpInput) {
    await User.updateOne({ _id }, { $set: { emailVerificationOtpHash: otpHash, emailVerificationOtpExpiration: expiration, emailVerificationAttempts: 0, lastOtpSentAt: new Date() } });
  }

  public async setPasswordResetOtp({ _id }: Pick<IUser, "_id">, { otpHash, expiration }: ISetOtpInput) {
    await User.updateOne({ _id }, { $set: { passwordResetOtpHash: otpHash, passwordResetOtpExpiration: expiration, passwordResetAttempts: 0, lastOtpSentAt: new Date() } });
  }

  // A sign-up that nobody has finished: no account yet.
  public isUnfinished(user: Pick<IUser, "status" | "emailVerified">) {
    return user.status === UserStatus.PendingVerification && !user.emailVerified;
  }

  // An unfinished sign-up too old to count, which the daily job hasn't removed
  // yet. It ends at the same moment as `signUpAgain`: a difference would tell
  // whether the email has an account.
  public isGivenUp(user: Pick<IUser, "status" | "emailVerified" | "createdAt">) {
    return this.isUnfinished(user) && user.createdAt <= this.signUpCutoff();
  }

  // ── Somebody signed up with an email that has an account (19 §D9) ──

  public async keepSignUpAgain({ _id }: Pick<IUser, "_id">, signUpAgain: ISignUpAgain) {
    await User.updateOne({ _id }, { $set: { signUpAgain } });
  }

  public signedUpAgain({ signUpAgain }: Pick<IUser, "signUpAgain">): ISignUpAgain | undefined {
    return signUpAgain && signUpAgain.at > this.signUpCutoff() ? signUpAgain : undefined;
  }

  // The password it brought is kept no longer than it counts (daily job).
  public async forgetOldSignUpAgain() {
    await User.updateMany({ "signUpAgain.at": { $lte: this.signUpCutoff() } }, { $unset: { signUpAgain: 1 } }).setOptions({ unscoped: UnscopedReason.SchedulerSweep });
  }

  // True for one request in 30 seconds: that one sends the email.
  public async claimAccountNotice({ _id }: Pick<IUser, "_id">): Promise<boolean> {
    const before = new Date(Date.now() - config.auth.otpResendCooldownSeconds * 1000);
    const { modifiedCount } = await User.updateOne({ _id, $or: [{ accountNoticeSentAt: { $exists: false } }, { accountNoticeSentAt: { $lte: before } }] }, { $set: { accountNoticeSentAt: new Date() } });
    return modifiedCount === 1;
  }

  // Another browser gave the password chosen at sign-up: it counts as the one
  // that signed up from now on.
  public async setSignUpBrowser(user: IUser, hash: string) {
    await User.updateOne({ _id: user._id }, { $set: this.isUnfinished(user) ? { signUpBrowserHash: hash } : { "signUpAgain.browserHash": hash } });
  }

  private signUpCutoff() {
    return new Date(Date.now() - config.auth.unverifiedRetentionDays * 24 * 60 * 60 * 1000);
  }

  // Counts one guess at an emailed code atomically, before the code is
  // compared: only while fewer than the maximum guesses were made and the
  // code has not expired. Concurrent guesses each take one of the remaining
  // tries, so the limit cannot be raced. Null when no try is left.
  public async consumeOtpAttempt(userId: Types.ObjectId, fields: IOtpFields, maxAttempts: number) {
    return User.findOneAndUpdate(
      {
        _id: userId,
        [fields.hash]: { $exists: true },
        [fields.attempts]: { $lt: maxAttempts },
        [fields.expiration]: { $gt: new Date() },
      },
      { $inc: { [fields.attempts]: 1 } },
      { returnDocument: "after" }
    ).select(`+${fields.hash}`);
  }

  // Email verification in one round trip: counts the guess on an unverified,
  // not deactivated account by email and returns it. Null when nothing
  // matched; the caller then reads the account to say why.
  // A verified email's code sent again within the repeat window: counted
  // like any guess (at most maxAttempts), and returned with the code's hash.
  public async consumeVerifiedRepeatAttempt(email: string, maxAttempts: number, windowMs: number) {
    return User.findOneAndUpdate(
      {
        email,
        emailVerified: true,
        status: { $ne: UserStatus.Deactivated },
        emailVerifiedCodeHash: { $exists: true },
        emailVerifiedAt: { $gt: new Date(Date.now() - windowMs) },
        emailVerificationAttempts: { $lt: maxAttempts },
      },
      { $inc: { emailVerificationAttempts: 1 } },
      { returnDocument: "after" }
    )
      .select("+emailVerifiedCodeHash +passwordHash +signUpBrowserHash")
      .setOptions({ unscoped: UnscopedReason.EmailVerificationLookup });
  }

  public async consumeEmailVerificationAttempt(email: string, fields: IOtpFields, maxAttempts: number) {
    return User.findOneAndUpdate(
      {
        email,
        emailVerified: false,
        status: { $ne: UserStatus.Deactivated },
        [fields.hash]: { $exists: true },
        [fields.attempts]: { $lt: maxAttempts },
        [fields.expiration]: { $gt: new Date() },
      },
      { $inc: { [fields.attempts]: 1 } },
      { returnDocument: "after" }
    )
      .select(`+${fields.hash} +passwordHash +signUpBrowserHash`)
      .setOptions({ unscoped: UnscopedReason.EmailVerificationLookup });
  }

  // The right code without a password to go with it isn't a guess: given back.
  public async giveBackOtpAttempt({ _id }: Pick<IUser, "_id">) {
    await User.updateOne({ _id, emailVerificationAttempts: { $gt: 0 } }, { $inc: { emailVerificationAttempts: -1 } });
  }

  // The code and whose password it is are both known: verified and signed in,
  // in one step. Null when this code no longer does it: the email was verified
  // a moment ago, or a newer sign-up took its place.
  public async finishSignUp(user: IUser, newPasswordHash: string | undefined, session: ClientSession) {
    const now = new Date();
    return User.findOneAndUpdate(
      { _id: user._id, emailVerified: false, status: UserStatus.PendingVerification, emailVerificationOtpHash: user.emailVerificationOtpHash },
      {
        $set: {
          emailVerified: true,
          status: UserStatus.Active,
          lastLoginAt: now,
          // Kept a short while, for an answer that gets lost.
          emailVerifiedCodeHash: user.emailVerificationOtpHash,
          emailVerifiedAt: now,
          emailVerificationAttempts: 0,
          ...(newPasswordHash && { passwordHash: newPasswordHash }),
        },
        $unset: { emailVerificationOtpHash: 1, emailVerificationOtpExpiration: 1, ...(newPasswordHash && { signUpBrowserHash: 1 }) },
      },
      { returnDocument: "after", session }
    );
  }

  public async markEmailVerified(user: IUser, session?: ClientSession) {
    user.emailVerified = true;
    if (user.status === UserStatus.PendingVerification) user.status = UserStatus.Active;
    // Kept a short while, so the same code sent again signs the person in.
    user.emailVerifiedCodeHash = user.emailVerificationOtpHash;
    user.emailVerifiedAt = new Date();
    user.emailVerificationOtpHash = undefined;
    user.emailVerificationOtpExpiration = undefined;
    user.emailVerificationAttempts = 0;
    return user.save({ session });
  }

  public async resetPassword(user: IUser, newPassword: string, session?: ClientSession) {
    user.passwordHash = await authUtil.hashPassword(newPassword);
    user.passwordResetOtpHash = undefined;
    user.passwordResetOtpExpiration = undefined;
    user.passwordResetAttempts = 0;
    // Whoever signed up with this email before has nothing to do with it now.
    user.signUpBrowserHash = undefined;
    user.signUpAgain = undefined;
    return user.save({ session });
  }

  public async recordLogin(user: IUser) {
    user.lastLoginAt = new Date();
    return user.save();
  }

  // The signed-in person's own switches (19 §B, §C).
  public async setFirstSteps(userId: Types.ObjectId, { checklistHidden, tourSeen }: IFirstStepsInput) {
    const update = {
      ...(checklistHidden && { $set: { checklistHiddenAt: new Date() } }),
      $unset: { ...(checklistHidden === false && { checklistHiddenAt: 1 }), ...(tourSeen && { tourWaiting: 1 }) },
    };
    return User.findOneAndUpdate({ _id: userId }, update, { returnDocument: "after" });
  }

  public toPublic(user: Pick<IUser, "_id" | "firstName" | "lastName" | "email" | "role" | "permissions" | "status" | "emailVerified" | "lastLoginAt" | "checklistHiddenAt" | "tourWaiting" | "createdAt">): IPublicUser {
    return {
      id: String(user._id),
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      role: user.role,
      // Owner/Admins have every permission; showing them keeps the client simple.
      permissions: user.role === Role.OwnerAdmin ? Object.values(Permission) : user.permissions,
      status: user.status,
      emailVerified: user.emailVerified,
      lastLoginAt: user.lastLoginAt,
      checklistHidden: Boolean(user.checklistHiddenAt),
      // Only a sales rep has a tour; one who became Owner has the checklist.
      tourWaiting: user.role === Role.SalesRep && Boolean(user.tourWaiting),
      createdAt: user.createdAt,
    };
  }

  public hasPermission(user: Pick<IUser, "role" | "permissions">, permission: Permission) {
    return user.role === Role.OwnerAdmin || user.permissions.includes(permission);
  }
}

export const userService = new UserService();
