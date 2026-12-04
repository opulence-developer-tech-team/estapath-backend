import { ClientSession, Types } from "mongoose";
import { User } from "./entity";
import { Permission, Role, UserStatus } from "./enum";
import { ICreateUserInput, IPublicUser, ISetOtpInput, IUser } from "./interface";
import { authUtil } from "../utils/auth";
import { UnscopedReason } from "../utils/enum";
import { IOtpFields } from "../auth/interface";

const OTP_FIELDS =
  "+emailVerificationOtpHash +emailVerificationOtpExpiration +emailVerificationAttempts +passwordResetOtpHash +passwordResetOtpExpiration +passwordResetAttempts";

class UserService {
  public async createUser(input: ICreateUserInput, session?: ClientSession) {
    const { password, ...rest } = input;
    const passwordHash = await authUtil.hashPassword(password);
    const [user] = await User.create([{ ...rest, passwordHash }], { session });
    return user;
  }

  // ── Unscoped lookups (07 §1a): each one is the only use of its reason ──

  public async emailExists(email: string, session?: ClientSession) {
    const found = await User.exists({ email })
      .setOptions({ unscoped: UnscopedReason.EmailUniquenessCheck })
      .session(session ?? null);
    return Boolean(found);
  }

  public async findForLogin(email: string) {
    return User.findOne({ email }).select("+passwordHash").setOptions({ unscoped: UnscopedReason.LoginByEmail });
  }

  public async findForEmailVerification(email: string) {
    return User.findOne({ email }).select(OTP_FIELDS).setOptions({ unscoped: UnscopedReason.EmailVerificationLookup });
  }

  public async findForPasswordReset(email: string) {
    return User.findOne({ email }).select(OTP_FIELDS).setOptions({ unscoped: UnscopedReason.PasswordResetLookup });
  }

  // An unverified sign-up older than the cut-off: a new sign-up with the
  // same email may replace it.
  public async findReplaceableUnverified(email: string, olderThan: Date, session?: ClientSession) {
    return User.findOne({ email, status: UserStatus.PendingVerification, emailVerified: false, createdAt: { $lte: olderThan } })
      .setOptions({ unscoped: UnscopedReason.UnverifiedTakeover })
      .session(session ?? null);
  }

  // Unverified sign-ups older than the cut-off, across organisations (daily job).
  public async findExpiredUnverified(olderThan: Date, limit: number) {
    return User.find({ status: UserStatus.PendingVerification, emailVerified: false, createdAt: { $lte: olderThan } })
      .sort({ createdAt: 1 })
      .limit(limit)
      .setOptions({ unscoped: UnscopedReason.SchedulerSweep });
  }

  public async findSessionPrincipal(id: Types.ObjectId | string) {
    return User.findById(id).setOptions({ unscoped: UnscopedReason.SessionPrincipalLoad });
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

  // Scoped: removes one person from the organisation in the context.
  public async deleteUser(id: Types.ObjectId, session: ClientSession) {
    await User.deleteOne({ _id: id }, { session });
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

  public async setRole(user: IUser, role: Role, session: ClientSession) {
    user.role = role;
    return user.save({ session });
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

  public async setEmailVerificationOtp(user: IUser, { otpHash, expiration }: ISetOtpInput, session?: ClientSession) {
    user.emailVerificationOtpHash = otpHash;
    user.emailVerificationOtpExpiration = expiration;
    user.emailVerificationAttempts = 0;
    user.lastOtpSentAt = new Date();
    return user.save({ session });
  }

  public async setPasswordResetOtp(user: IUser, { otpHash, expiration }: ISetOtpInput, session?: ClientSession) {
    user.passwordResetOtpHash = otpHash;
    user.passwordResetOtpExpiration = expiration;
    user.passwordResetAttempts = 0;
    user.lastOtpSentAt = new Date();
    return user.save({ session });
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

  public async markEmailVerified(user: IUser, session?: ClientSession) {
    user.emailVerified = true;
    if (user.status === UserStatus.PendingVerification) user.status = UserStatus.Active;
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
    return user.save({ session });
  }

  public async recordLogin(user: IUser) {
    user.lastLoginAt = new Date();
    return user.save();
  }

  public toPublic(user: Pick<IUser, "_id" | "firstName" | "lastName" | "email" | "role" | "permissions" | "status" | "emailVerified" | "lastLoginAt" | "createdAt">): IPublicUser {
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
      createdAt: user.createdAt,
    };
  }

  public hasPermission(user: Pick<IUser, "role" | "permissions">, permission: Permission) {
    return user.role === Role.OwnerAdmin || user.permissions.includes(permission);
  }
}

export const userService = new UserService();
