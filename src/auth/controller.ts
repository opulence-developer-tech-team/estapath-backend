import { Request, Response } from "express";
import { Types } from "mongoose";
import { CustomRequest } from "../utils/interface";
import { AccountNotice, ActorType, CookieName, MessageResponse } from "../utils/enum";
import { AppError } from "../utils/error";
import { googleSignInService } from "../googleSignIn/service";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import { sendAccountNoticeMail, sendEmailVerificationMail, sendPasswordResetMail } from "../utils/email";
import config from "../config";
import { authService } from "./service";
import { OtpCheckResult, OtpPurpose } from "./enum";
import { createCompanyWithOwner } from "./newCompany";
import { IEmailInput, IEmailVerifyInput, IFirstPasswordInput, ILoginInput, IPendingVerification, IResetPasswordInput, ISignUpInput, IWaysIn } from "./interface";
import { organizationService } from "../organization/service";
import { OrganizationStatus } from "../organization/enum";
import { userService } from "../user/service";
import { Role, UserStatus } from "../user/enum";
import { IFirstStepsInput, IUser } from "../user/interface";
import { IOrganization } from "../organization/interface";
import { sessionService } from "../session/service";
import { RefreshOutcome, SessionPrincipalType, SessionRevokedReason } from "../session/enum";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { unverifiedAccountService } from "../unverifiedAccount/service";
import { UnverifiedRemovalReason } from "../unverifiedAccount/enum";
import { authThrottleService } from "../authThrottle/service";
import { AuthThrottleAction } from "../authThrottle/enum";

const HAS_PASSWORD = "You already have a password. To change it, use \"Forgot password?\" on the sign-in page.";
const PASSWORD_RESET_SENT = "If an account exists for this email, we have sent a code to reset the password.";

class AuthController {
  public async signUp(req: Request, res: Response) {
    const body: ISignUpInput = req.body;

    // Independent work side by side (P2-FIX): the per-email limit, the
    // existing account (one read answers both "taken" and "may be taken
    // over") and the slow password hash.
    const [throttle, existing, passwordHash] = await Promise.all([
      authThrottleService.state(AuthThrottleAction.CodeRequest, body.email),
      userService.findForSignUp(body.email),
      authUtil.hashPassword(body.password),
    ]);
    if (throttle.lockedSeconds) return authThrottleService.lockedResponse(res, AuthThrottleAction.CodeRequest, throttle.lockedSeconds);
    const counted = authThrottleService.record(AuthThrottleAction.CodeRequest, body.email);

    // An account left unverified for over 24 hours may be taken over (QA2
    // answer 7); any other existing account blocks the sign-up.
    const replaceable = existing && unverifiedAccountService.isReplaceable(existing) ? existing : null;
    if (existing && !replaceable) {
      await counted;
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
    const [, user] = await Promise.all([
      counted,
      transactionUtil.run(async (session) => {
        if (replaceable && !(await unverifiedAccountService.remove(replaceable, UnverifiedRemovalReason.TakenOver, session))) throw new AppError(409, "An account with this email already exists. Please sign in instead.");

        const created = await createCompanyWithOwner(
          body,
          {
            firstName: body.firstName,
            lastName: body.lastName,
            email: body.email,
            passwordHash,
            status: UserStatus.PendingVerification,
            emailVerified: false,
            emailVerificationOtpHash: otpHash,
            emailVerificationOtpExpiration: expiration,
            lastOtpSentAt: new Date(),
          },
          session
        );
        return created.user;
      }),
    ]);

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

    // Counts the guess and loads the account in one round trip.
    const { result, user } = await authService.checkEmailVerificationOtp(email, otp);
    // The same code again soon after it verified the email: the first
    // answer was lost (a timeout, a reload), so sign the person in (A1).
    const repeat = result === OtpCheckResult.RepeatOfVerified;
    if ((result !== OtpCheckResult.Valid && !repeat) || !user) {
      return utils.customResponse({
        status: 400,
        res,
        message: MessageResponse.Error,
        description: authService.otpErrorDescription(result),
        data: null,
      });
    }

    return requestContext.runInOrganization(
      user.organizationId,
      async () => {
        // Verified and signed in together: the account, the new session and
        // both audit events commit as one; the organisation is read
        // alongside.
        const [organization, started] = await Promise.all([
          organizationService.findById(user.organizationId),
          transactionUtil.run(async (session) => {
            if (!repeat) await userService.markEmailVerified(user, session, true);
            const issued = await authService.createSession(req, SessionPrincipalType.User, user._id, user.organizationId, session);
            await auditEventService.recordMany(
              [
                ...(repeat ? [] : [{ action: AuditAction.UserEmailVerified, entity: AuditEntity.User, entityId: user._id }]),
                { action: AuditAction.UserLoggedIn, entity: AuditEntity.User, entityId: user._id },
              ],
              session
            );
            return issued;
          }),
        ]);

        authService.setSessionCookies(res, started);
        return this.signedIn(res, user, organization!, "Email verified. Welcome to Estapath!");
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

    // The lockout and the account (with its organisation) are read together.
    const [throttle, found] = await Promise.all([
      authThrottleService.state(AuthThrottleAction.SignIn, email),
      userService.findForLogin(email),
    ]);

    // Locked emails are refused before the password is checked, so guessing
    // stops even when the guess would be right.
    if (throttle.lockedSeconds) return authThrottleService.lockedResponse(res, AuthThrottleAction.SignIn, throttle.lockedSeconds);

    const user = found?.user;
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

    // A successful sign-in starts the count again (only when there is one).
    const cleared = throttle.hasRecord ? authThrottleService.clear(AuthThrottleAction.SignIn, email) : Promise.resolve();

    if (user.status === UserStatus.Deactivated) {
      await cleared;
      return utils.customResponse({
        status: 403,
        res,
        message: MessageResponse.Deactivated,
        description: "Your account has been deactivated. Please contact your organisation's owner.",
        data: null,
      });
    }

    const organization = found.organization;
    if (!organization || organization.status === OrganizationStatus.Suspended) {
      await cleared;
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
          const sending = authService.resendAvailableInSeconds(user) === 0 ? this.sendVerificationCode(user) : Promise.resolve();
          await Promise.all([cleared, sending]);
          const data: IPendingVerification = {
            email,
            resendAvailableInSeconds: authService.resendAvailableInSeconds(user),
          };
          return utils.customResponse({
            status: 200,
            res,
            message: MessageResponse.VerifyEmail,
            description: "Please verify your email. We sent you a code.",
            data,
          });
        }

        await cleared;
        return this.completeLogin(req, res, user, organization, "Login successful.");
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
    const user = issued ? (await userService.loadSessionPrincipal(issued.session.principalId))?.user : null;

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

    // Independent writes, sent together (P2-FIX). Revoking by id is
    // conditional, so no read is needed first.
    const userId = payload ? new Types.ObjectId(payload.sub) : undefined;
    await Promise.all([
      presented ? sessionService.revokeByRefreshToken(presented, SessionRevokedReason.Logout) : undefined,
      payload && Types.ObjectId.isValid(payload.sid)
        ? sessionService.revoke(new Types.ObjectId(payload.sid), SessionRevokedReason.Logout)
        : undefined,
      payload?.org && userId
        ? requestContext.runInOrganization(new Types.ObjectId(payload.org), () =>
            auditEventService.record({
              action: AuditAction.UserLoggedOut,
              entity: AuditEntity.User,
              entityId: userId,
              actorType: ActorType.User,
              actorId: userId,
            })
          )
        : undefined,
    ]);

    authUtil.clearSessionCookies(res, SessionPrincipalType.User);
    // On a shared computer, the next person mustn't find this one's page.
    authUtil.clearGoogleCookie(res, CookieName.GoogleFinish);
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

  public async firstSteps(req: CustomRequest, res: Response) {
    const body: IFirstStepsInput = req.body;
    const user = await userService.setFirstSteps(req.userId!, body);
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Saved.", data: { user: userService.toPublic(user!) } });
  }

  public async waysIn(req: CustomRequest, res: Response) {
    const user = (await userService.findOwnWithPassword(req.userId!))!;
    const data: IWaysIn = {
      hasPassword: Boolean(user.passwordHash),
      google: user.googleJoinedAt ? { email: user.googleEmail!, joinedAt: user.googleJoinedAt } : null,
      googleOffered: googleSignInService.offered && user.role === Role.OwnerAdmin,
    };
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Ways to sign in fetched successfully.", data });
  }

  // The code comes from "request-password-reset", like any reset. This
  // device and the others stay signed in: nothing old stops being valid.
  public async firstPassword(req: CustomRequest, res: Response) {
    const { otp, newPassword }: IFirstPasswordInput = req.body;
    const user = (await userService.findOwnWithPassword(req.userId!))!;
    if (user.passwordHash) throw new AppError(409, HAS_PASSWORD);

    const result = await authService.checkOtp(user, otp, OtpPurpose.PasswordReset);
    if (result !== OtpCheckResult.Valid) throw new AppError(400, authService.otpErrorDescription(result));

    const passwordHash = await authUtil.hashPassword(newPassword);
    await transactionUtil.run(async (session) => {
      if (!(await userService.setFirstPassword(user._id, passwordHash, session))) throw new AppError(409, HAS_PASSWORD);
      await auditEventService.record({ action: AuditAction.UserPasswordSet, entity: AuditEntity.User, entityId: user._id }, session);
    });
    sendAccountNoticeMail({ email: user.email, firstName: user.firstName, notice: AccountNotice.FirstPassword, timezone: req.organization!.timezone });
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Password set. You can sign in with it from now on.", data: null });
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

        const first = !user.passwordHash;
        // The code proved the email, so an unverified account becomes
        // verified; every other device is signed out.
        await transactionUtil.run(async (session) => {
          await userService.resetPassword(user, newPassword, session);
          if (!user.emailVerified) await userService.markEmailVerified(user, session);
          await sessionService.revokeAllForPrincipal(user._id, SessionRevokedReason.PasswordReset, session);
          await auditEventService.record(
            { action: first ? AuditAction.UserPasswordSet : AuditAction.UserPasswordReset, entity: AuditEntity.User, entityId: user._id },
            session
          );
        });
        if (first) {
          const organization = await organizationService.findById(user.organizationId);
          sendAccountNoticeMail({ email: user.email, firstName: user.firstName, notice: AccountNotice.FirstPassword, timezone: organization!.timezone });
        }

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
  // The three writes don't depend on each other, so they go together.
  private async completeLogin(req: Request, res: Response, user: IUser, organization: IOrganization, description: string) {
    const [started] = await Promise.all([
      authService.createSession(req, SessionPrincipalType.User, user._id, user.organizationId),
      userService.recordLogin(user),
      auditEventService.record({ action: AuditAction.UserLoggedIn, entity: AuditEntity.User, entityId: user._id }),
    ]);
    authService.setSessionCookies(res, started);
    authUtil.clearGoogleCookie(res, CookieName.GoogleFinish);
    return this.signedIn(res, user, organization, description);
  }

  private signedIn(res: Response, user: IUser, organization: IOrganization, description: string) {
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
