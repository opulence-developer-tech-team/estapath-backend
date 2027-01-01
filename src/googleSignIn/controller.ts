import { Request, Response } from "express";
import { Types } from "mongoose";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { passwordConfirmed } from "../auth/password";
import { authService } from "../auth/service";
import config from "../config";
import { organizationService } from "../organization/service";
import { SessionRevokedReason } from "../session/enum";
import { sessionService } from "../session/service";
import { IUserWithOrganization } from "../user/interface";
import { userService } from "../user/service";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { AccountNotice, CookieName, MessageResponse, RequestSource } from "../utils/enum";
import { sendAccountNoticeMail } from "../utils/email";
import { AppError } from "../utils/error";
import { CustomRequest } from "../utils/interface";
import Logging from "../utils/loggin";
import { transactionUtil } from "../utils/transaction";
import { googleClient } from "./client";
import { GOOGLE_ISSUERS, GOOGLE_LIMITS, GOOGLE_PATHS } from "./constants";
import { GooglePage, GoogleRefusal } from "./enum";
import { GoogleNoAnswerError, GoogleRefusedError } from "./error";
import { googleFinishService } from "./finish";
import { IFinishCompanyInput, IGoogleFinished, IGoogleFinishInput, IGooglePerson, IGoogleReturnQuery, IGoogleSignIn, IGoogleStartInput, IPasswordInput } from "./interface";
import { googleSignInService } from "./service";

const NO_ANSWER = "Google isn't answering. Use your email and password, or try again.";
const NOT_OFFERED = "Signing in with Google isn't available here. Use your email and password.";
const SET_A_PASSWORD = "Set a password first, so you can still get in without Google.";
const SECURITY_PAGE = "/settings/security";
const MINUTE_MS = 60_000;

class GoogleSignInController {
  // Whether to show the button at all: both Google settings are there.
  public async offered(_req: Request, res: Response) {
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Google sign-in fetched successfully.", data: { offered: googleSignInService.offered } });
  }

  public async start(req: Request, res: Response) {
    const { redirectTo }: IGoogleStartInput = req.body;
    return this.toGoogle(res, redirectTo);
  }

  private async toGoogle(res: Response, redirectTo?: string, joining?: { userId: Types.ObjectId; sessionId: Types.ObjectId }) {
    if (!googleSignInService.offered) throw new AppError(404, NOT_OFFERED);
    try {
      const { handle, url } = await googleSignInService.start(redirectTo, joining);
      authUtil.setGoogleCookie(res, CookieName.GoogleStart, handle, GOOGLE_LIMITS.startMinutes * MINUTE_MS);
      return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Go on with Google.", data: { url } });
    } catch (error) {
      if (!(error instanceof GoogleNoAnswerError)) throw error;
      Logging.warn(error.message);
      throw new AppError(503, NO_ANSWER);
    }
  }

  /**
   * Google sends the browser here. Every way out is a move to a page of our
   * own app, without a reason, an email or a name in its address: the
   * finishing page asks for those with its cookie (19 §D1, correction 3).
   */
  public async return(req: Request, res: Response) {
    const query = utils.input<IGoogleReturnQuery>(res, RequestSource.Query);
    const handle = req.cookies?.[CookieName.GoogleStart];
    authUtil.clearGoogleCookie(res, CookieName.GoogleStart);
    if (typeof handle !== "string" || !query.state) return this.startAgain(res);

    const started = await googleSignInService.useStart(handle, query.state);
    if (!started) {
      if (!(await googleSignInService.wasUsed(handle, query.state))) return this.startAgain(res);
      // Back or refresh after signing in: their Home.
      return req.cookies?.[CookieName.SessionHint] ? this.toApp(res) : this.toPage(res, GooglePage.AlreadyUsed);
    }

    if (query.iss && !GOOGLE_ISSUERS.includes(query.iss)) return this.refused(res, started, GoogleRefusal.Issuer);
    if (query.error || !query.code) return this.toPage(res, GooglePage.Declined, started);

    let person: IGooglePerson;
    try {
      person = await googleClient.personFor(query.code, { nonce: started.nonce!, codeVerifier: started.codeVerifier! });
    } catch (error) {
      if (error instanceof GoogleRefusedError) return this.refused(res, started, error.refusal);
      if (!(error instanceof GoogleNoAnswerError)) throw error;
      Logging.warn(error.message);
      return this.toPage(res, GooglePage.NoAnswer, started);
    }

    if (started.joinUserId) {
      const joined = await googleFinishService.joinFromSettings(started, person);
      if (typeof joined === "string") return this.toPage(res, joined, started);
      this.tellJoined(joined);
      return this.toApp(res, started.returnTo);
    }

    const { page, companyName, signIn } = await googleSignInService.decide(person);
    if (!signIn) return this.toPage(res, page!, started, person, companyName);

    // Their Google email may have changed; ours stays (row 10a).
    signIn.user.googleEmail = person.email;
    const { started: session } = (await googleFinishService.signIn(req, signIn))!;
    authService.setSessionCookies(res, session);
    return this.toApp(res, started.returnTo);
  }

  /**
   * The finishing page's answer: the password once (row 2), or a company
   * (rows 1, 8 and 9). Who it is comes from the cookie's record, never from
   * what was sent.
   */
  public async finish(req: Request, res: Response) {
    const body: IGoogleFinishInput = req.body;
    const handle = req.cookies?.[CookieName.GoogleFinish];
    const record = typeof handle === "string" ? await googleSignInService.findFinishing(handle) : null;
    if (!record?.sub || !record.email) throw new AppError(409, "Start again from this browser.", MessageResponse.Conflict);

    let finished: IGoogleFinished = { again: true };
    if (!record.finishedUserId) {
      if (body.password !== undefined) {
        const person = googleFinishService.personOf(record);
        const decision = await googleSignInService.decide(person);
        if (decision.page === GooglePage.Password) {
          const { user } = decision.account!;
          if (!(await passwordConfirmed(res, user.email, body.password, user.passwordHash))) return;
          finished = await googleFinishService.join(req, record, user);
          if (finished.in) this.tellJoined(finished.in);
        } else finished = { changed: decision };
      } else finished = await googleFinishService.newCompany(req, record, body as IFinishCompanyInput);
    }

    // Finished before, or joined meanwhile in another tab: in.
    const signedIn = finished.in ?? (finished.again ? await googleFinishService.again(req, record) : finished.changed?.signIn ? await googleFinishService.signIn(req, finished.changed.signIn) : null);
    if (signedIn) {
      authService.setSessionCookies(res, signedIn.started);
      const data = { user: userService.toPublic(signedIn.user), organization: organizationService.toPublic(signedIn.organization!) };
      return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Welcome to Estapath!", data });
    }
    if (finished.changed?.page) await googleSignInService.changePage(record, finished.changed);
    throw new AppError(409, "Something changed while you were finishing.", MessageResponse.Conflict);
  }

  // Settings, Security: the password again, then Google. Somebody at an
  // unlocked phone can't join their own account.
  public async join(req: CustomRequest, res: Response) {
    const { password }: IPasswordInput = req.body;
    const user = (await userService.findOwnWithPassword(req.userId!))!;
    if (user.googleJoinedAt) throw new AppError(409, "A Google account is joined already. Take it off first.");
    if (!user.passwordHash) throw new AppError(409, SET_A_PASSWORD);
    if (!(await passwordConfirmed(res, user.email, password, user.passwordHash))) return;
    return this.toGoogle(res, SECURITY_PAGE, { userId: user._id, sessionId: req.sessionId! });
  }

  public async takeOff(req: CustomRequest, res: Response) {
    const { password }: IPasswordInput = req.body;
    const user = (await userService.findOwnWithPassword(req.userId!))!;
    if (!user.googleJoinedAt) throw new AppError(409, "No Google account is joined.");
    // Otherwise they would be left with no way in.
    if (!user.passwordHash) throw new AppError(409, SET_A_PASSWORD);
    if (!(await passwordConfirmed(res, user.email, password, user.passwordHash))) return;
    await transactionUtil.run(async (session) => {
      await userService.takeGoogleOff(user, session);
      // Somebody else may have joined their own Google and be in by it.
      await sessionService.revokeAllForPrincipal(user._id, SessionRevokedReason.GoogleTakenOff, session, req.sessionId);
      await auditEventService.record({ action: AuditAction.UserGoogleTakenOff, entity: AuditEntity.User, entityId: user._id }, session);
    });
    sendAccountNoticeMail({ email: user.email, firstName: user.firstName, notice: AccountNotice.GoogleTakenOff, timezone: req.organization!.timezone });
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Google is off, and your other devices are signed out.", data: null });
  }

  // What the finishing page must show. Never kept by the browser.
  public async pending(req: Request, res: Response) {
    const handle = req.cookies?.[CookieName.GoogleFinish];
    const record = typeof handle === "string" ? await googleSignInService.findFinishing(handle) : null;
    res.setHeader("Cache-Control", "no-store");
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Google sign-in fetched successfully.", data: googleSignInService.toPending(record) });
  }

  // ── helpers ──

  private tellJoined({ user, organization }: IUserWithOrganization) {
    sendAccountNoticeMail({ email: user.email, firstName: user.firstName, notice: AccountNotice.GoogleJoined, timezone: organization!.timezone });
  }

  private refused(res: Response, started: IGoogleSignIn, refusal: GoogleRefusal) {
    Logging.warn(`Google's answer was refused: ${refusal}`);
    return this.toPage(res, refusal === GoogleRefusal.NotConfirmed ? GooglePage.NotConfirmed : GooglePage.BadAnswer, started);
  }

  private async toPage(res: Response, page: GooglePage, started?: IGoogleSignIn, person?: IGooglePerson, companyName?: string) {
    const handle = await googleSignInService.keepPage(page, started, person, companyName);
    authUtil.setGoogleCookie(res, CookieName.GoogleFinish, handle, GOOGLE_LIMITS.finishMinutes * MINUTE_MS);
    return this.toApp(res, GOOGLE_PATHS.finishing);
  }

  // Nothing is known about this browser, so nothing is kept for it.
  private startAgain(res: Response) {
    authUtil.clearGoogleCookie(res, CookieName.GoogleFinish);
    return this.toApp(res, GOOGLE_PATHS.finishing);
  }

  private toApp(res: Response, path = "/dashboard") {
    return res.redirect(303, `${config.app.appUrl}${path}`);
  }
}

export const googleSignInController = new GoogleSignInController();
