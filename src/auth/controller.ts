import { Request, Response } from "express";
import { Types } from "mongoose";
import { CustomRequest } from "../utils/interface";
import { AccountNotice, ActorType, CookieName, MessageResponse, SignUpNotice } from "../utils/enum";
import { AppError, isDuplicateKeyError } from "../utils/error";
import { googleSignInService } from "../googleSignIn/service";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import { sendAccountNoticeMail, sendEmailVerificationMail, sendPasswordResetMail, sendSignUpNoticeMail } from "../utils/email";
import config from "../config";
import { authService } from "./service";
import { OtpCheckResult, OtpPurpose } from "./enum";
import { createCompanyWithOwner } from "./newCompany";
import { passwordConfirmed } from "./password";
import { signUpBrowser } from "./signUpBrowser";
import { IEmailInput, IEmailVerifyInput, IFirstPasswordInput, ILoginInput, IPasswordNeeded, IPendingVerification, IResetPasswordInput, ISignUpInput, IWaysIn } from "./interface";
import { organizationService } from "../organization/service";
import { OrganizationStatus } from "../organization/enum";
import { userService } from "../user/service";
import Logging from "../utils/loggin";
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
const CODE_REFUSED = "That code didn't work. A code lasts 10 minutes and allows 5 tries. Use the newest email, or ask for a new code.";
// Sign-ups with one email at the same moment: one is saved each time round, so
// five at once need five. A person sends one, or two by mistake.
const SIGN_UP_TRIES = 6;
const PASSWORD_RESET_SENT = "If an account exists for this email, we have sent a code to reset the password.";

class AuthController {
  /**
   * The same answer whatever the email has (19 §D9): only its inbox learns
   * that there is an account. An unfinished sign-up gives way to this one.
   */
  public async signUp(req: Request, res: Response) {
    const body: ISignUpInput = req.body;

    const [throttle, existing] = await Promise.all([authThrottleService.state(AuthThrottleAction.CodeRequest, body.email), userService.findForSignUp(body.email)]);
    if (throttle.lockedSeconds) return authThrottleService.lockedResponse(res, AuthThrottleAction.CodeRequest, throttle.lockedSeconds);
    await authThrottleService.record(AuthThrottleAction.CodeRequest, body.email);

    const browserHash = signUpBrowser.hashFor(req, body.email);
    let done = await this.signUpOver(existing, body, browserHash);
    // Another sign-up with this email, or its code, came in the same moment.
    for (let tries = 1; !done && tries < SIGN_UP_TRIES; tries += 1) done = await this.signUpOver(await userService.findForSignUp(body.email), body, browserHash);
    // Still not: the others' sign-up stands, and its code is in the inbox. The
    // answer stays the same, and the owner of the inbox can choose a password.
    if (!done) Logging.warn("Sign-up: other sign-ups with the same email kept coming first.");

    return this.codeSent(res, 201, body.email, `Check your email. We sent a message to ${body.email}.`);
  }

  // False when what `existing` says is no longer true.
  private async signUpOver(existing: IUser | null, body: ISignUpInput, signUpBrowserHash: string): Promise<boolean> {
    if (existing && !userService.isUnfinished(existing)) {
      // The same salt, so signing in still costs one slow hash.
      const passwordHash = await authUtil.hashPassword(body.password, existing.passwordHash);
      await requestContext.runInOrganization(existing.organizationId, async () => {
        await userService.keepSignUpAgain(existing, { passwordHash, browserHash: signUpBrowserHash, at: new Date() });
        await this.tellOwner(existing);
      });
      return true;
    }

    // A code sent moments ago still works, for this sign-up now: no second
    // email in 30 seconds.
    const sentJustNow = existing?.emailVerificationOtpHash && authService.resendAvailableInSeconds(existing) > 0 ? existing : null;
    const issued = sentJustNow ? null : authService.issueOtp();
    const passwordHash = await authUtil.hashPassword(body.password);
    try {
      // The organisation and its first Owner/Admin are created together.
      const user = await transactionUtil.run(async (session) => {
        if (existing && !(await unverifiedAccountService.remove(existing, UnverifiedRemovalReason.TakenOver, session))) return null;
        const created = await createCompanyWithOwner(
          body,
          {
            firstName: body.firstName,
            lastName: body.lastName,
            email: body.email,
            passwordHash,
            signUpBrowserHash,
            status: UserStatus.PendingVerification,
            emailVerified: false,
            emailVerificationOtpHash: issued?.otpHash ?? sentJustNow!.emailVerificationOtpHash,
            emailVerificationOtpExpiration: issued?.expiration ?? sentJustNow!.emailVerificationOtpExpiration,
            emailVerificationAttempts: sentJustNow?.emailVerificationAttempts ?? 0,
            lastOtpSentAt: sentJustNow?.lastOtpSentAt ?? new Date(),
          },
          session
        );
        return created.user;
      });
      if (!user) return false;
      if (issued) sendEmailVerificationMail({ email: user.email, firstName: user.firstName, otp: issued.otp });
      return true;
    } catch (error) {
      // One email, one account: the database took the other one, or they kept
      // colliding until the transaction gave up (409).
      if (isDuplicateKeyError(error) || (error instanceof AppError && error.status === 409)) return false;
      throw error;
    }
  }

  /**
   * The code proves the inbox, not who chose the password (19 §D9, correction
   * 2). So it comes with one of: the browser that signed up, the password
   * chosen then, or a new one. Alone, it does nothing and isn't used up.
   */
  public async verifyEmail(req: Request, res: Response): Promise<Response | void> {
    const { email, otp, password, newPassword }: IEmailVerifyInput = req.body;

    // Counts the guess and loads the account in one round trip.
    const [throttle, { result, user }] = await Promise.all([authThrottleService.state(AuthThrottleAction.WrongCode, email), authService.checkEmailVerificationOtp(email, otp)]);
    if (throttle.lockedSeconds) return authThrottleService.lockedResponse(res, AuthThrottleAction.WrongCode, throttle.lockedSeconds);
    if (result === OtpCheckResult.Invalid || !user) return this.wrongCode(res, email);
    // The same code again soon after it verified the email: the first answer
    // was lost (a timeout, a reload), so sign the person in (A1). It changes
    // no password any more.
    const repeat = result === OtpCheckResult.RepeatOfVerified;
    const typed = password ?? (repeat ? newPassword : undefined);

    return requestContext.runInOrganization(
      user.organizationId,
      async () => {
        const choosesNew = newPassword !== undefined && !repeat;
        if (!choosesNew && !signUpBrowser.is(req, user.signUpBrowserHash)) {
          if (typed === undefined) {
            const [organization] = await Promise.all([organizationService.findById(user.organizationId), userService.giveBackOtpAttempt(user)]);
            const data: IPasswordNeeded = { email, companyName: organization!.name };
            return utils.customResponse({ status: 200, res, message: MessageResponse.PasswordNeeded, description: "Your email is confirmed. Enter the password chosen for this account, or choose a new one.", data });
          }
          // A wrong one counts with sign-in's own, and has answered already.
          if (!(await passwordConfirmed(res, email, typed, user.passwordHash))) return userService.giveBackOtpAttempt(user);
        }
        const newPasswordHash = choosesNew ? await authUtil.hashPassword(newPassword) : undefined;

        // Verified and signed in together: the account, the new session and
        // the audit events commit as one; the organisation is read alongside.
        const [organization, done] = await Promise.all([
          organizationService.findById(user.organizationId),
          transactionUtil.run(async (session) => {
            const person = repeat ? user : await userService.finishSignUp(user, newPasswordHash, session);
            if (!person) return null;
            const started = await authService.createSession(req, SessionPrincipalType.User, user._id, user.organizationId, session);
            const actions = [...(repeat ? [] : [AuditAction.UserEmailVerified]), ...(newPasswordHash ? [AuditAction.UserPasswordReset] : []), AuditAction.UserLoggedIn];
            await auditEventService.recordMany(
              actions.map((action) => ({ action, entity: AuditEntity.User, entityId: user._id })),
              session
            );
            return { person, started };
          }),
        ]);
        // The same code twice at once: the other one did it, and this is its
        // repeat.
        if (!done) return this.verifyEmail(req, res);

        authService.setSessionCookies(res, done.started);
        authUtil.clearGoogleCookie(res, CookieName.GoogleFinish);
        return this.signedIn(res, done.person, organization!, "Email verified. Welcome to Estapath!");
      },
      { actorType: ActorType.User, actorId: user._id }
    );
  }

  public async resendVerificationOtp(req: Request, res: Response) {
    const { email }: IEmailInput = req.body;
    const user = await userService.findForEmailVerification(email);

    const locked = await authThrottleService.consume(AuthThrottleAction.CodeRequest, email);
    if (locked) return authThrottleService.lockedResponse(res, AuthThrottleAction.CodeRequest, locked);

    // Whatever is sent, or nothing, the answer is the same.
    if (user) {
      await requestContext.runInOrganization(user.organizationId, async () => {
        if (userService.isUnfinished(user)) await this.sendVerificationCode(user);
        else if (userService.signedUpAgain(user)) await this.tellOwner(user);
      });
    }
    return this.codeSent(res, 200, email, "If this email is waiting for a code, a new one is on its way.", MessageResponse.Success);
  }

  public async login(req: Request, res: Response) {
    const startedAt = performance.now();
    const { email, password }: ILoginInput = req.body;

    // The lockout and the account (with its organisation) are read together.
    const [throttle, found] = await Promise.all([
      authThrottleService.state(AuthThrottleAction.SignIn, email),
      userService.findForLogin(email),
    ]);

    // Locked emails are refused before the password is checked, so guessing
    // stops even when the guess would be right.
    if (throttle.lockedSeconds) return authThrottleService.lockedResponse(res, AuthThrottleAction.SignIn, throttle.lockedSeconds);

    const user = found && !userService.isGivenUp(found.user) ? found.user : undefined;
    // The password typed at a sign-up with this email, which had an account
    // already: it opens nothing, and gets the answer of an unfinished one.
    const signedUpAgain = user && userService.signedUpAgain(user);
    const matches = await authUtil.matchingPassword(password, { chosen: user?.passwordHash, again: signedUpAgain?.passwordHash });
    if (user && !matches.chosen && matches.again) return this.askForCode(req, res, user, signedUpAgain!.browserHash, startedAt);

    if (!user || !matches.chosen) {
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

    // Right password, unverified email: the emailed code is asked for.
    if (userService.isUnfinished(user)) return this.askForCode(req, res, user, user.signUpBrowserHash, startedAt);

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

    const organization = found!.organization;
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
    authUtil.clearGoogleCookie(res, CookieName.GoogleFinish);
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

    const [throttle, result] = await Promise.all([authThrottleService.state(AuthThrottleAction.WrongCode, user.email), authService.checkOtp(user, otp, OtpPurpose.PasswordReset)]);
    if (throttle.lockedSeconds) return authThrottleService.lockedResponse(res, AuthThrottleAction.WrongCode, throttle.lockedSeconds);
    if (result !== OtpCheckResult.Valid) return this.wrongCode(res, user.email);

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
    const [throttle, user] = await Promise.all([authThrottleService.state(AuthThrottleAction.WrongCode, email), userService.findForPasswordReset(email)]);
    if (throttle.lockedSeconds) return authThrottleService.lockedResponse(res, AuthThrottleAction.WrongCode, throttle.lockedSeconds);

    if (!user || user.status === UserStatus.Deactivated) return this.wrongCode(res, email);

    return requestContext.runInOrganization(
      user.organizationId,
      async () => {
        const result = await authService.checkOtp(user, otp, OtpPurpose.PasswordReset);
        if (result !== OtpCheckResult.Valid) return this.wrongCode(res, email);

        const first = !user.passwordHash;
        // The code proved the email, so an unverified account becomes
        // verified; every other device is signed out.
        const replaced = await transactionUtil.run(async (session) => {
          // A newer sign-up took this unfinished one's place a moment ago.
          if (!(await userService.findById(user._id, session))) return true;
          await userService.resetPassword(user, newPassword, session);
          if (!user.emailVerified) await userService.markEmailVerified(user, session);
          await sessionService.revokeAllForPrincipal(user._id, SessionRevokedReason.PasswordReset, session);
          await auditEventService.record(
            { action: first ? AuditAction.UserPasswordSet : AuditAction.UserPasswordReset, entity: AuditEntity.User, entityId: user._id },
            session
          );
          return false;
        });
        if (replaced) return this.codeRefused(res);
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

  /**
   * A new code gives five new tries, so the wrong ones are also counted over
   * all the codes of an email, for a day (19 §D9). By email, whether or not it
   * has an account: the lock tells nothing.
   */
  private async wrongCode(res: Response, email: string) {
    const nowLocked = await authThrottleService.record(AuthThrottleAction.WrongCode, email);
    return nowLocked ? authThrottleService.lockedResponse(res, AuthThrottleAction.WrongCode, nowLocked) : this.codeRefused(res);
  }

  // One sentence for every code that doesn't work: which reason it was would
  // tell whether the email has an account.
  private codeRefused(res: Response) {
    return utils.customResponse({ status: 400, res, message: MessageResponse.Error, description: CODE_REFUSED, data: null });
  }

  // The seconds are always the full wait: what is left of it would tell too.
  private codeSent(res: Response, status: number, email: string, description: string, message = MessageResponse.VerifyEmail) {
    const data: IPendingVerification = { email, resendAvailableInSeconds: config.auth.otpResendCooldownSeconds };
    return utils.customResponse({ status, res, message, description, data });
  }

  /**
   * The password typed at sign-up, before the email is verified; or at a
   * sign-up with an email that had an account. Both get this answer, and the
   * inbox gets the code or the truth. It never starts the count of wrong
   * passwords again: a stranger who signed up with somebody's email could
   * otherwise guess that person's password for ever. It counts as a request for
   * a code; past the limit nothing is sent, and the answer stays the same.
   */
  private async askForCode(req: Request, res: Response, user: IUser, browserHash: string | undefined, startedAt: number) {
    const locked = await authThrottleService.consume(AuthThrottleAction.CodeRequest, user.email);
    await requestContext.runInOrganization(user.organizationId, () =>
      Promise.all([
        locked ? undefined : userService.isUnfinished(user) ? this.sendVerificationCode(user) : this.tellOwner(user),
        signUpBrowser.is(req, browserHash) ? undefined : userService.setSignUpBrowser(user, signUpBrowser.trust(res)),
      ])
    );
    await utils.waitUntil(startedAt + config.auth.codeAnswerMs);
    return this.codeSent(res, 200, user.email, "Please verify your email. We sent you a code.");
  }

  private async tellOwner(user: IUser) {
    if (!(await userService.claimAccountNotice(user))) return;
    sendSignUpNoticeMail({ email: user.email, firstName: user.firstName, notice: user.status === UserStatus.Deactivated ? SignUpNotice.Deactivated : SignUpNotice.HasAccount });
  }

  // Unless one was sent in the last 30 seconds.
  private async sendVerificationCode(user: IUser) {
    if (authService.resendAvailableInSeconds(user) > 0) return;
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
