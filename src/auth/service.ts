import { Request, Response } from "express";
import { Types } from "mongoose";
import config from "../config";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { OtpCheckResult, OtpPurpose } from "./enum";
import { IIssuedOtp } from "./interface";
import { IUser } from "../user/interface";
import { SessionPrincipalType } from "../session/enum";
import { sessionService } from "../session/service";

class AuthService {
  public issueOtp(): IIssuedOtp {
    const otp = utils.generateOtp(config.auth.otpLength);
    return {
      otp,
      otpHash: authUtil.sha256(otp),
      expiration: utils.addMinutes(new Date(), config.auth.otpTtlMinutes),
    };
  }

  public resendAvailableInSeconds(user: Pick<IUser, "lastOtpSentAt">) {
    return utils.secondsUntil(user.lastOtpSentAt, config.auth.otpResendCooldownSeconds);
  }

  // Codes are compared by hash, expire after 10 minutes and allow 5 tries
  // (Q12). A wrong try is counted on the user before answering.
  public async checkOtp(user: IUser, otp: string, purpose: OtpPurpose): Promise<OtpCheckResult> {
    const isVerification = purpose === OtpPurpose.EmailVerification;
    const hash = isVerification ? user.emailVerificationOtpHash : user.passwordResetOtpHash;
    const expiration = isVerification ? user.emailVerificationOtpExpiration : user.passwordResetOtpExpiration;
    const attempts = (isVerification ? user.emailVerificationAttempts : user.passwordResetAttempts) ?? 0;

    if (!hash || !expiration) return OtpCheckResult.NoneActive;
    if (attempts >= config.auth.otpMaxAttempts) return OtpCheckResult.TooManyAttempts;
    if (expiration.getTime() < Date.now()) return OtpCheckResult.Expired;

    if (!authUtil.safeEqual(hash, authUtil.sha256(otp))) {
      if (isVerification) user.emailVerificationAttempts = attempts + 1;
      else user.passwordResetAttempts = attempts + 1;
      await user.save();
      return OtpCheckResult.Invalid;
    }

    return OtpCheckResult.Valid;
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
