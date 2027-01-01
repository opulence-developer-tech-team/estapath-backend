import { Request, Response } from "express";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { authService } from "../auth/service";
import config from "../config";
import { SessionPrincipalType } from "../session/enum";
import { userService } from "../user/service";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { ActorType, CookieName, MessageResponse, RequestSource } from "../utils/enum";
import { AppError } from "../utils/error";
import Logging from "../utils/loggin";
import { requestContext } from "../utils/requestContext";
import { googleClient } from "./client";
import { GOOGLE_ISSUERS, GOOGLE_LIMITS, GOOGLE_PATHS } from "./constants";
import { GooglePage, GoogleRefusal } from "./enum";
import { GoogleNoAnswerError, GoogleRefusedError } from "./error";
import { IGooglePerson, IGoogleReturnQuery, IGoogleSignIn, IGoogleStartInput } from "./interface";
import { googleSignInService } from "./service";

const NO_ANSWER = "Google isn't answering. Use your email and password, or try again.";
const MINUTE_MS = 60_000;

class GoogleSignInController {
  // Whether to show the button at all: both Google settings are there.
  public async offered(_req: Request, res: Response) {
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Google sign-in fetched successfully.", data: { offered: googleSignInService.offered } });
  }

  public async start(req: Request, res: Response) {
    if (!googleSignInService.offered) throw new AppError(404, "Signing in with Google isn't available here. Use your email and password.");
    const { redirectTo }: IGoogleStartInput = req.body;
    try {
      const { handle, url } = await googleSignInService.start(redirectTo);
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

    const { page, companyName, signIn } = await googleSignInService.decide(person);
    if (!signIn) return this.toPage(res, page!, started, person, companyName);

    const { user } = signIn;
    await requestContext.runInOrganization(
      user.organizationId,
      async () => {
        const [session] = await Promise.all([
          authService.createSession(req, SessionPrincipalType.User, user._id, user.organizationId),
          userService.recordLogin(user),
          auditEventService.record({ action: AuditAction.UserLoggedIn, entity: AuditEntity.User, entityId: user._id }),
        ]);
        authService.setSessionCookies(res, session);
      },
      { actorType: ActorType.User, actorId: user._id }
    );
    authUtil.clearGoogleCookie(res, CookieName.GoogleFinish);
    return this.toApp(res, started.returnTo);
  }

  // What the finishing page must show. Never kept by the browser.
  public async pending(req: Request, res: Response) {
    const handle = req.cookies?.[CookieName.GoogleFinish];
    const record = typeof handle === "string" ? await googleSignInService.findFinishing(handle) : null;
    res.setHeader("Cache-Control", "no-store");
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Google sign-in fetched successfully.", data: googleSignInService.toPending(record) });
  }

  // ── helpers ──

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
