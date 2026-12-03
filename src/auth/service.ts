import { Request, Response } from "express";
import { Types } from "mongoose";
import config from "../config";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { OtpCheckResult, OtpPurpose, UserOtpField } from "./enum";
import { IIssuedOtp, IOtpFields } from "./interface";
import { userService } from "../user/service";
import { IUser } from "../user/interface";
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

    if (!counted) {
      // Nothing matched: say why, from the user as loaded.
      if (!user.get(fields.hash) || !user.get(fields.expiration)) return OtpCheckResult.NoneActive;
      if ((user.get(fields.expiration) as Date).getTime() <= Date.now()) return OtpCheckResult.Expired;
      return OtpCheckResult.TooManyAttempts;
    }

    const storedHash = counted.get(fields.hash) as string;
    return authUtil.safeEqual(storedHash, authUtil.keyedHash(otp)) ? OtpCheckResult.Valid : OtpCheckResult.Invalid;
  }

  public otpErrorDescription(result: OtpCheckResult) {
    switch (result) {
      case OtpCheckResult.Expired:
        return "This code has expired. Please request a new one.";
      case OtpCheckResult.TooManyAttempts:
        return "Too many wrong codes. Please request a new one.";
      case OtpCheckResult.NoneActive:
        return "There is no active code for this email. Please request a new one.";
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
    const { session, refreshToken } = await sessionService.createSession({
      principalType,
      principalId,
      organizationId,
      userAgent: req.get("user-agent"),
      ip: req.ip,
    });

    const accessToken = authUtil.generateAccessToken({
      sub: String(principalId),
      sid: String(session._id),
      org: organizationId ? String(organizationId) : undefined,
      typ: principalType,
    });

    authUtil.setSessionCookies(res, principalType, { accessToken, refreshToken });
    return session;
  }
}

export const authService = new AuthService();
