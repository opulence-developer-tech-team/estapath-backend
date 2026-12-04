import { Request, Response } from "express";
import { Types } from "mongoose";
import { CustomRequest } from "../utils/interface";
import { ActorType, CookieName, MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import { sendEmailVerificationMail, sendPasswordResetMail } from "../utils/email";
import config from "../config";
import { marketConfig } from "../config/market";
import { authService } from "./service";
import { OtpCheckResult, OtpPurpose } from "./enum";
import { IEmailInput, IEmailVerifyInput, ILoginInput, IPendingVerification, IResetPasswordInput, ISignUpInput } from "./interface";
import { organizationService } from "../organization/service";
import { OrganizationCreatedVia, OrganizationStatus } from "../organization/enum";
import { userService } from "../user/service";
import { Role, UserStatus } from "../user/enum";
import { IUser } from "../user/interface";
import { sessionService } from "../session/service";
import { RefreshOutcome, SessionPrincipalType, SessionRevokedReason } from "../session/enum";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { unverifiedAccountService } from "../unverifiedAccount/service";
import { UnverifiedRemovalReason } from "../unverifiedAccount/enum";
import { authThrottleService } from "../authThrottle/service";
import { AuthThrottleAction } from "../authThrottle/enum";

const PASSWORD_RESET_SENT = "If an account exists for this email, we have sent a code to reset the password.";

class AuthController {
  public async signUp(req: Request, res: Response) {
    const body: ISignUpInput = req.body;
    const market = marketConfig.get(body.country)!;

    const locked = await authThrottleService.consume(AuthThrottleAction.CodeRequest, body.email);
    if (locked) return authThrottleService.lockedResponse(res, AuthThrottleAction.CodeRequest, locked);

    // An account left unverified for over 24 hours may be taken over (QA2
    // answer 7); any other existing account blocks the sign-up.
    const replaceable = await unverifiedAccountService.findReplaceable(body.email);
    if (!replaceable && (await userService.emailExists(body.email))) {
      return utils.customResponse({
        status: 409,
        res,
        message: MessageResponse.Error,
        description: "An account with this email already exists. Please sign in instead.",
        data: null,
      });
    }

    const { otp, otpHash, expiration } = authService.issueOtp();

    // The organisation and its first Owner/Admin are created together.
    const user = await transactionUtil.run(async (session) => {
      if (replaceable) await unverifiedAccountService.remove(replaceable, UnverifiedRemovalReason.TakenOver, session);

      const organization = await organizationService.createOrganization(
        {
          name: body.organizationName,
          country: market.country,
          currency: body.currency,
          timezone: body.timezone,
          locale: market.locale,
          createdVia: OrganizationCreatedVia.SelfSignup,
        },
        session
      );

      return requestContext.runInOrganization(organization._id, async () => {
        const created = await userService.createUser(
          {
            organizationId: organization._id,
            firstName: body.firstName,
            lastName: body.lastName,
            email: body.email,
            password: body.password,
            role: Role.OwnerAdmin,
            status: UserStatus.PendingVerification,
            emailVerified: false,
            emailVerificationOtpHash: otpHash,
            emailVerificationOtpExpiration: expiration,
            lastOtpSentAt: new Date(),
          },
          session
        );

        await auditEventService.record(
          {
            action: AuditAction.OrganizationCreated,
            entity: AuditEntity.Organization,
            entityId: organization._id,
            actorType: ActorType.User,
            actorId: created._id,
            details: { country: organization.country, currency: organization.currency, timezone: organization.timezone },
          },
          session
        );
        await auditEventService.record(
          {
            action: AuditAction.UserSignedUp,
            entity: AuditEntity.User,
            entityId: created._id,
            actorType: ActorType.User,
            actorId: created._id,
          },
          session
        );

        return created;
      });
    });

    sendEmailVerificationMail({ email: user.email, firstName: user.firstName, otp });

    const data: IPendingVerification = {
      email: user.email,
      resendAvailableInSeconds: authService.resendAvailableInSeconds(user),
    };

    return utils.customResponse({
      status: 201,
      res,
      message: MessageResponse.VerifyEmail,
      description: "Account created. Enter the code we sent to your email.",
      data,
    });
  }

  public async verifyEmail(req: Request, res: Response) {
    const { email, otp }: IEmailVerifyInput = req.body;
    const user = await userService.findForEmailVerification(email);

    if (!user || user.status === UserStatus.Deactivated) {
      return utils.customResponse({
        status: 400,
        res,
        message: MessageResponse.Error,
        description: authService.otpErrorDescription(OtpCheckResult.NoneActive),
        data: null,
      });
    }

    if (user.emailVerified) {
      return utils.customResponse({
        status: 400,
        res,
        message: MessageResponse.Error,
        description: "This email is already verified. Please sign in.",
        data: null,
      });
    }

    return requestContext.runInOrganization(
      user.organizationId,
      async () => {
        const result = await authService.checkOtp(user, otp, OtpPurpose.EmailVerification);
        if (result !== OtpCheckResult.Valid) {
          return utils.customResponse({
            status: 400,
            res,
            message: MessageResponse.Error,
            description: authService.otpErrorDescription(result),
            data: null,
          });
        }

        await transactionUtil.run(async (session) => {
          await userService.markEmailVerified(user, session);
          await auditEventService.record(
            { action: AuditAction.UserEmailVerified, entity: AuditEntity.User, entityId: user._id },
            session
          );
        });

        return this.completeLogin(req, res, user, "Email verified. Welcome to Estapath!");
      },
      { actorType: ActorType.User, actorId: user._id }
    );
  }

  public async resendVerificationOtp(req: Request, res: Response) {
    const { email }: IEmailInput = req.body;
    const user = await userService.findForEmailVerification(email);
    const description = "If this email needs verifying, we have sent a new code.";

    const locked = await authThrottleService.consume(AuthThrottleAction.CodeRequest, email);
    if (locked) return authThrottleService.lockedResponse(res, AuthThrottleAction.CodeRequest, locked);

    // Same answer whether or not the account exists.
    if (!user || user.emailVerified || user.status === UserStatus.Deactivated) {
      return utils.customResponse({
        status: 200,
        res,
        message: MessageResponse.Success,
        description,
        data: { email, resendAvailableInSeconds: 0 },
      });
    }

    const wait = authService.resendAvailableInSeconds(user);
    if (wait > 0) {
      return utils.customResponse({
        status: 429,
        res,
        message: MessageResponse.Error,
        description: `Please wait ${wait} seconds before asking for a new code.`,
        data: { retryAfterSeconds: wait },
      });
    }

    await requestContext.runInOrganization(user.organizationId, () => this.sendVerificationCode(user));

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description,
      data: { email, resendAvailableInSeconds: authService.resendAvailableInSeconds(user) },
    });
  }

  public async login(req: Request, res: Response) {
    const { email, password }: ILoginInput = req.body;

    // Locked emails are refused before the password is checked, so guessing
    // stops even when the guess would be right.
    const locked = await authThrottleService.lockedFor(AuthThrottleAction.SignIn, email);
    if (locked) return authThrottleService.lockedResponse(res, AuthThrottleAction.SignIn, locked);

    const user = await userService.findForLogin(email);
    const passwordMatches = await authUtil.comparePassword(password, user?.passwordHash);

    if (!user || !passwordMatches) {
      const nowLocked = await authThrottleService.record(AuthThrottleAction.SignIn, email);
      if (nowLocked) return authThrottleService.lockedResponse(res, AuthThrottleAction.SignIn, nowLocked);
      return utils.customResponse({
        status: 401,
        res,
        message: MessageResponse.Error,
        description: "Email or password is incorrect.",
        data: null,
      });
    }

    await authThrottleService.clear(AuthThrottleAction.SignIn, email);

    if (user.status === UserStatus.Deactivated) {
      return utils.customResponse({
        status: 403,
        res,
        message: MessageResponse.Deactivated,
        description: "Your account has been deactivated. Please contact your organisation's owner.",
        data: null,
      });
    }

    const organization = await organizationService.findById(user.organizationId);
    if (!organization || organization.status === OrganizationStatus.Suspended) {
      return utils.customResponse({
        status: 403,
        res,
        message: MessageResponse.Suspended,
        description: "Your organisation's account is suspended. Please contact support.",
        data: null,
      });
    }

    return requestContext.runInOrganization(
      user.organizationId,
      async () => {
        // Right password, unverified email: send a code (unless one was sent
        // in the last 30 seconds) and ask for it.
        if (!user.emailVerified) {
          const verificationUser = (await userService.findForEmailVerification(email))!;
          if (authService.resendAvailableInSeconds(verificationUser) === 0) {
            await this.sendVerificationCode(verificationUser);
          }
          const data: IPendingVerification = {
            email,
            resendAvailableInSeconds: authService.resendAvailableInSeconds(verificationUser),
          };
          return utils.customResponse({
            status: 200,
            res,
            message: MessageResponse.VerifyEmail,
            description: "Please verify your email. We sent you a code.",
            data,
          });
        }

        return this.completeLogin(req, res, user, "Login successful.");
      },
      { actorType: ActorType.User, actorId: user._id }
    );
  }

  public async refresh(req: Request, res: Response) {
    const presented = req.cookies?.[CookieName.RefreshToken];
    const result = presented
      ? await sessionService.rotate(presented, SessionPrincipalType.User)
      : { outcome: RefreshOutcome.Invalid };

    if (result.outcome === RefreshOutcome.Concurrent) {
      // Another tab refreshed a moment ago; its new cookies are already set.
      return utils.customResponse({
        status: 409,
        res,
        message: MessageResponse.Conflict,
        description: "Session was just refreshed. Retry the request.",
        data: null,
      });
    }

    if (result.outcome === RefreshOutcome.ReuseDetected && result.revokedSession?.organizationId) {
      const revoked = result.revokedSession;
      await requestContext.runInOrganization(revoked.organizationId!, () =>
        auditEventService.record({
          action: AuditAction.SessionReuseDetected,
          entity: AuditEntity.Session,
          entityId: revoked._id,
          actorType: ActorType.System,
          details: { userId: String(revoked.principalId) },
        })
      );
    }

    const issued = result.issued;
    const user = issued ? await userService.findSessionPrincipal(issued.session.principalId) : null;

    if (!issued || !user || user.status === UserStatus.Deactivated) {
      authUtil.clearSessionCookies(res, SessionPrincipalType.User);
      return utils.customResponse({
        status: 401,
        res,
        message: MessageResponse.Error,
        description: "Session expired. Please sign in again.",
        data: null,
      });
    }

    const accessToken = authUtil.generateAccessToken({
      sub: String(user._id),
      sid: String(issued.session._id),
      org: String(user.organizationId),
      typ: SessionPrincipalType.User,
    });
    authUtil.setSessionCookies(res, SessionPrincipalType.User, { accessToken, refreshToken: issued.refreshToken });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Session refreshed.",
      data: null,
    });
  }

  // Ends this device's session; always succeeds.
  public async logout(req: Request, res: Response) {
    const presented = req.cookies?.[CookieName.RefreshToken];
    const accessToken = req.cookies?.[CookieName.AccessToken];
    const payload = accessToken ? authUtil.verifyAccessToken(accessToken, SessionPrincipalType.User) : null;

    if (presented) await sessionService.revokeByRefreshToken(presented, SessionRevokedReason.Logout);
    if (payload) {
      const session = await sessionService.findActiveById(payload.sid, SessionPrincipalType.User);
      if (session) await sessionService.revoke(session._id, SessionRevokedReason.Logout);
      if (payload.org) {
        const userId = new Types.ObjectId(payload.sub);
        await requestContext.runInOrganization(new Types.ObjectId(payload.org), () =>
          auditEventService.record({
            action: AuditAction.UserLoggedOut,
            entity: AuditEntity.User,
            entityId: userId,
            actorType: ActorType.User,
            actorId: userId,
          })
        );
      }
    }

    authUtil.clearSessionCookies(res, SessionPrincipalType.User);
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Logged out.",
      data: null,
    });
  }

  public async logoutEverywhere(req: CustomRequest, res: Response) {
    const user = req.user!;

    const revoked = await transactionUtil.run(async (session) => {
      const count = await sessionService.revokeAllForPrincipal(user._id, SessionRevokedReason.LogoutAll, session);
      await auditEventService.record(
        { action: AuditAction.UserLoggedOutEverywhere, entity: AuditEntity.User, entityId: user._id, details: { sessions: count } },
        session
      );
      return count;
    });

    authUtil.clearSessionCookies(res, SessionPrincipalType.User);
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: `Logged out of ${revoked} ${revoked === 1 ? "device" : "devices"}.`,
      data: { sessionsRevoked: revoked },
    });
  }

  public async me(req: CustomRequest, res: Response) {
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Account fetched successfully.",
      data: {
        user: userService.toPublic(req.user!),
        organization: organizationService.toPublic(req.organization!),
      },
    });
  }

  public async requestPasswordReset(req: Request, res: Response) {
    const { email }: IEmailInput = req.body;

    const locked = await authThrottleService.consume(AuthThrottleAction.PasswordReset, email);
    if (locked) return authThrottleService.lockedResponse(res, AuthThrottleAction.PasswordReset, locked);

    const user = await userService.findForPasswordReset(email);

    // The same answer whether or not the account exists (no enumeration).
    if (user && user.status !== UserStatus.Deactivated && authService.resendAvailableInSeconds(user) === 0) {
      const { otp, otpHash, expiration } = authService.issueOtp();
      await requestContext.runInOrganization(user.organizationId, () =>
        userService.setPasswordResetOtp(user, { otpHash, expiration })
      );
      sendPasswordResetMail({ email: user.email, firstName: user.firstName, otp });
    }

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: PASSWORD_RESET_SENT,
      data: { email, resendAvailableInSeconds: config.auth.otpResendCooldownSeconds },
    });
  }

  public async resetPassword(req: Request, res: Response) {
    const { email, otp, newPassword }: IResetPasswordInput = req.body;
    const user = await userService.findForPasswordReset(email);

    if (!user || user.status === UserStatus.Deactivated) {
      return utils.customResponse({
        status: 400,
        res,
        message: MessageResponse.Error,
        description: authService.otpErrorDescription(OtpCheckResult.NoneActive),
        data: null,
      });
    }

    return requestContext.runInOrganization(
      user.organizationId,
      async () => {
        const result = await authService.checkOtp(user, otp, OtpPurpose.PasswordReset);
        if (result !== OtpCheckResult.Valid) {
          return utils.customResponse({
            status: 400,
            res,
            message: MessageResponse.Error,
            description: authService.otpErrorDescription(result),
            data: null,
          });
        }

        // The code proved the email, so an unverified account becomes
        // verified; every other device is signed out.
        await transactionUtil.run(async (session) => {
          await userService.resetPassword(user, newPassword, session);
          if (!user.emailVerified) await userService.markEmailVerified(user, session);
          await sessionService.revokeAllForPrincipal(user._id, SessionRevokedReason.PasswordReset, session);
          await auditEventService.record(
            { action: AuditAction.UserPasswordReset, entity: AuditEntity.User, entityId: user._id },
            session
          );
        });

        return utils.customResponse({
          status: 200,
          res,
          message: MessageResponse.Success,
          description: "Password changed. Please sign in with your new password.",
          data: null,
        });
      },
      { actorType: ActorType.User, actorId: user._id }
    );
  }

  // ── helpers ──

  private async sendVerificationCode(user: IUser) {
    const { otp, otpHash, expiration } = authService.issueOtp();
    await userService.setEmailVerificationOtp(user, { otpHash, expiration });
    sendEmailVerificationMail({ email: user.email, firstName: user.firstName, otp });
  }

  // Inside runInOrganization: session, cookies, last login, audit, response.
  private async completeLogin(req: Request, res: Response, user: IUser, description: string) {
    const organization = (await organizationService.findById(user.organizationId))!;
    await authService.startSession(req, res, SessionPrincipalType.User, user._id, user.organizationId);
    await userService.recordLogin(user);
    await auditEventService.record({ action: AuditAction.UserLoggedIn, entity: AuditEntity.User, entityId: user._id });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description,
      data: {
        user: userService.toPublic(user),
        organization: organizationService.toPublic(organization),
      },
    });
  }
}

export const authController = new AuthController();
