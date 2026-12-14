import { Request, Response } from "express";
import { ClientSession, Types } from "mongoose";
import config from "../config";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { OtpCheckResult, OtpPurpose, UserOtpField } from "./enum";
import { IEmailVerificationCheck, IIssuedOtp, IOtpFields, IStartedSession } from "./interface";
import { userService } from "../user/service";
import { IUser } from "../user/interface";
import { UserStatus } from "../user/enum";
import { SessionPrincipalType } from "../session/enum";
import { sessionService } from "../session/service";

const OTP_FIELDS: Record<OtpPurpose, IOtpFields> = {
  [OtpPurpose.EmailVerification]: {
    hash: UserOtpField.EmailVerificationHash,
    expiration: UserOtpField.EmailVerificationExpiration,
    attempts: UserOtpField.EmailVerificationAttempts,
  },
  [OtpPurpose.PasswordReset]: {
    hash: UserOtpField.PasswordResetHash,
    expiration: UserOtpField.PasswordResetExpiration,
    attempts: UserOtpField.PasswordResetAttempts,
  },
};

class AuthService {
  public issueOtp(): IIssuedOtp {
    const otp = utils.generateOtp(config.auth.otpLength);
    return {
      otp,
      otpHash: authUtil.keyedHash(otp),
      expiration: utils.addMinutes(new Date(), config.auth.otpTtlMinutes),
    };
  }

  public resendAvailableInSeconds(user: Pick<IUser, "lastOtpSentAt">) {
    return utils.secondsUntil(user.lastOtpSentAt, config.auth.otpResendCooldownSeconds);
  }

  // Codes are compared by keyed hash, expire after 10 minutes and allow 5
  // tries (Q12). The try is counted atomically before the code is compared
  // (userService.consumeOtpAttempt), so concurrent guesses can't exceed it.
  public async checkOtp(user: IUser, otp: string, purpose: OtpPurpose): Promise<OtpCheckResult> {
    const fields = OTP_FIELDS[purpose];
    const counted = await userService.consumeOtpAttempt(user._id, fields, config.auth.otpMaxAttempts);
    if (!counted) return this.whyNotCounted(user, fields);
    return this.compare(counted, fields, otp);
  }

  // Email verification by email: the guess is counted and the account
  // returned in one round trip. Only when nothing matched is the account
  // read again, to say why (P2-FIX).
  public async checkEmailVerificationOtp(email: string, otp: string): Promise<IEmailVerificationCheck> {
    const fields = OTP_FIELDS[OtpPurpose.EmailVerification];
    const counted = await userService.consumeEmailVerificationAttempt(email, fields, config.auth.otpMaxAttempts);
    if (counted) return { result: this.compare(counted, fields, otp), user: counted };

    const user = await userService.findForEmailVerification(email);
    if (!user || user.status === UserStatus.Deactivated) return { result: OtpCheckResult.NoneActive, user: null };
    if (user.emailVerified) {
      const repeat = await userService.consumeVerifiedRepeatAttempt(email, config.auth.otpMaxAttempts, config.auth.repeatWindowMinutes * 60_000);
      const same = repeat?.emailVerifiedCodeHash && authUtil.safeEqual(repeat.emailVerifiedCodeHash, authUtil.keyedHash(otp));
      return { result: same ? OtpCheckResult.RepeatOfVerified : OtpCheckResult.AlreadyVerified, user };
    }
    return { result: this.whyNotCounted(user, fields), user };
  }

  private compare(counted: IUser, fields: IOtpFields, otp: string) {
    const storedHash = counted.get(fields.hash) as string;
    return authUtil.safeEqual(storedHash, authUtil.keyedHash(otp)) ? OtpCheckResult.Valid : OtpCheckResult.Invalid;
  }

  // Nothing matched: say why, from the user as loaded.
  private whyNotCounted(user: IUser, fields: IOtpFields) {
    if (!user.get(fields.hash) || !user.get(fields.expiration)) return OtpCheckResult.NoneActive;
    if ((user.get(fields.expiration) as Date).getTime() <= Date.now()) return OtpCheckResult.Expired;
    return OtpCheckResult.TooManyAttempts;
  }

  public otpErrorDescription(result: OtpCheckResult) {
    switch (result) {
      case OtpCheckResult.Expired:
        return "This code has expired. Please request a new one.";
      case OtpCheckResult.TooManyAttempts:
        return "Too many wrong codes. Please request a new one.";
      case OtpCheckResult.NoneActive:
        return "There is no active code for this email. Please request a new one.";
      case OtpCheckResult.AlreadyVerified:
        return "This email is already verified. Please sign in.";
      default:
        return "That code is not correct.";
    }
  }

  // Creates the session and sets the cookies (Q11).
  public async startSession(
    req: Request,
    res: Response,
    principalType: SessionPrincipalType,
    principalId: Types.ObjectId,
    organizationId?: Types.ObjectId
  ) {
    const issued = await this.createSession(req, principalType, principalId, organizationId);
    this.setSessionCookies(res, issued);
    return issued.session;
  }

  // The session alone, so it can be written inside a transaction; the
  // cookies are set once it has committed (setSessionCookies).
  public async createSession(
    req: Request,
    principalType: SessionPrincipalType,
    principalId: Types.ObjectId,
    organizationId?: Types.ObjectId,
    session?: ClientSession
  ): Promise<IStartedSession> {
    const created = await sessionService.createSession(
      {
        principalType,
        principalId,
        organizationId,
        userAgent: req.get("user-agent"),
        ip: req.ip,
      },
      session
    );

    const accessToken = authUtil.generateAccessToken({
      sub: String(principalId),
      sid: String(created.session._id),
      org: organizationId ? String(organizationId) : undefined,
      typ: principalType,
    });

    return { session: created.session, principalType, tokens: { accessToken, refreshToken: created.refreshToken } };
  }

  public setSessionCookies(res: Response, issued: IStartedSession) {
    authUtil.setSessionCookies(res, issued.principalType, issued.tokens);
  }
}

export const authService = new AuthService();
