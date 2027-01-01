import { ClientSession, Types } from "mongoose";
import config from "../config";
import { invitationService } from "../invitation/service";
import { OrganizationStatus } from "../organization/enum";
import { IStartedSession } from "../auth/interface";
import { Role, UserStatus } from "../user/enum";
import { userService } from "../user/service";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { safePath } from "../utils/safePath";
import { GoogleSignIn } from "./entity";
import { googleClient } from "./client";
import { GOOGLE_LIMITS } from "./constants";
import { GooglePage, GoogleSignInStage } from "./enum";
import { IGoogleDecision, IGooglePending, IGooglePerson, IGoogleSignIn, IStartedGoogleSignIn } from "./interface";

// Pages that say who is finishing: only these get the email back.
const PAGES_WITH_EMAIL = [GooglePage.NewCompany, GooglePage.Password, GooglePage.OtherGoogleAccount, GooglePage.NotForReps, GooglePage.Invited];

// Sign in with Google (19 §D): the start, the return, and what each meeting
// of accounts comes to. Nobody is signed in here; the controller does that.
class GoogleSignInService {
  public get offered() {
    return Boolean(config.google.clientId);
  }

  // `joining`: a signed-in Owner who just gave their password.
  public async start(redirectTo?: string, joining?: { userId: Types.ObjectId; sessionId: Types.ObjectId }): Promise<IStartedGoogleSignIn> {
    const handle = authUtil.randomToken();
    const [state, nonce, codeVerifier] = [authUtil.randomToken(), authUtil.randomToken(), authUtil.randomToken()];
    // Asked first: when Google is down there is nothing to keep.
    const url = await googleClient.signInUrl({ state, nonce, codeVerifier });
    await GoogleSignIn.create({
      stage: GoogleSignInStage.Started,
      handleHash: authUtil.sha256(handle),
      state,
      nonce,
      codeVerifier,
      returnTo: safePath(redirectTo),
      joinUserId: joining?.userId,
      joinSessionId: joining?.sessionId,
      expiresAt: utils.addMinutes(new Date(), GOOGLE_LIMITS.startMinutes),
    });
    return { handle, url };
  }

  // Used up in one step, before Google is asked, so of two returns at once
  // only one goes on.
  public async useStart(handle: string, state: string): Promise<IGoogleSignIn | null> {
    return GoogleSignIn.findOneAndUpdate(
      { handleHash: authUtil.sha256(handle), stage: GoogleSignInStage.Started, state, usedAt: { $exists: false }, expiresAt: { $gt: new Date() } },
      { $set: { usedAt: new Date() } }
    );
  }

  public async wasUsed(handle: string, state: string) {
    return Boolean(await GoogleSignIn.exists({ handleHash: authUtil.sha256(handle), stage: GoogleSignInStage.Started, state, usedAt: { $exists: true } }));
  }

  // 19 §D4. `sub` decides first; the email only when nobody has it. A person
  // is signed in here in one case only: an active Owner who joined Google.
  // With `session`, as of that transaction: one read after the other, since
  // a transaction takes one at a time.
  public async decide(person: IGooglePerson, session?: ClientSession): Promise<IGoogleDecision> {
    const people = () => userService.findForGoogle(person.sub, person.email, session);
    const waiting = () => invitationService.findWaitingForEmail(person.email, session);
    const [found, invitation] = session ? [await people(), await waiting()] : await Promise.all([people(), waiting()]);
    const joined = found.find(({ user }) => user.googleSub === person.sub);
    const account = joined ?? found.find(({ user }) => user.email === person.email);

    // Nobody, or a sign-up nobody finished: Google proved what they never did.
    const unfinished = account && !account.user.emailVerified && account.user.status === UserStatus.PendingVerification;
    if (!account || unfinished) {
      const left = unfinished ? { unfinished: account.user } : {};
      return invitation ? { page: GooglePage.Invited, companyName: invitation.companyName, ...left } : { page: GooglePage.NewCompany, ...left };
    }

    const { user, organization } = account;
    if (user.status === UserStatus.Deactivated) return { page: GooglePage.Deactivated };
    if (!organization || organization.status === OrganizationStatus.Suspended) return { page: GooglePage.Suspended };
    if (user.role !== Role.OwnerAdmin) return { page: GooglePage.NotForReps };
    if (joined) return { signIn: { user, organization } };
    return user.googleSub ? { page: GooglePage.OtherGoogleAccount } : { page: GooglePage.Password, account };
  }

  // A new handle with its own 30 minutes; the old one opens nothing.
  public async keepPage(page: GooglePage, started?: Pick<IGoogleSignIn, "returnTo" | "joinUserId"> | null, person?: IGooglePerson, companyName?: string): Promise<string> {
    const handle = authUtil.randomToken();
    await GoogleSignIn.create({
      stage: GoogleSignInStage.Finishing,
      handleHash: authUtil.sha256(handle),
      page,
      returnTo: started?.returnTo,
      joining: started?.joinUserId ? true : undefined,
      ...(person && PAGES_WITH_EMAIL.includes(page) && person),
      companyName,
      expiresAt: utils.addMinutes(new Date(), GOOGLE_LIMITS.finishMinutes),
    });
    return handle;
  }

  public async findFinishing(handle: string) {
    return GoogleSignIn.findOne({ handleHash: authUtil.sha256(handle), stage: GoogleSignInStage.Finishing, expiresAt: { $gt: new Date() } });
  }

  // Between the return and the finish something changed: the page with it.
  // What no longer belongs on the new page goes.
  public async changePage(record: IGoogleSignIn, { page, companyName }: IGoogleDecision) {
    await GoogleSignIn.updateOne({ _id: record._id }, companyName ? { $set: { page, companyName } } : { $set: { page }, $unset: { companyName: 1 } });
  }

  public async alreadyFinished(id: Types.ObjectId, session: ClientSession) {
    return Boolean(await GoogleSignIn.exists({ _id: id, finishedUserId: { $exists: true } }).session(session));
  }

  // In the same transaction as what it finishes: of two at once, the second
  // starts over and finds it finished.
  public async markFinished(id: Types.ObjectId, { session: started }: IStartedSession, session: ClientSession) {
    await GoogleSignIn.updateOne({ _id: id }, { $set: { finishedUserId: started.principalId, finishedSessionId: started._id, usedAt: new Date() } }, { session });
  }

  public toPending(record: IGoogleSignIn | null): IGooglePending {
    if (!record?.page) return { page: GooglePage.StartAgain };
    return {
      page: record.page,
      ...(record.returnTo && { returnTo: record.returnTo }),
      ...(record.joining && { joining: true }),
      ...(record.email && PAGES_WITH_EMAIL.includes(record.page) && { email: record.email }),
      ...(record.companyName && { companyName: record.companyName }),
      ...([GooglePage.NewCompany, GooglePage.Invited].includes(record.page) && { askFirstName: !record.firstName, askLastName: !record.lastName }),
    };
  }
}

export const googleSignInService = new GoogleSignInService();
