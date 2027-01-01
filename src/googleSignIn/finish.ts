import { Request } from "express";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { createCompanyWithOwner } from "../auth/newCompany";
import { IStartedSession } from "../auth/interface";
import { authService } from "../auth/service";
import { OrganizationStatus } from "../organization/enum";
import { organizationService } from "../organization/service";
import { SessionPrincipalType } from "../session/enum";
import { unverifiedAccountService } from "../unverifiedAccount/service";
import { UnverifiedRemovalReason } from "../unverifiedAccount/enum";
import { Role, UserStatus } from "../user/enum";
import { IUser, IUserWithOrganization } from "../user/interface";
import { userService } from "../user/service";
import { ActorType } from "../utils/enum";
import { AppError, LockConflictError, isDuplicateKeyError } from "../utils/error";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import { GoogleSignIn } from "./entity";
import { GooglePage } from "./enum";
import { IFinishCompanyInput, IGoogleFinished, IGooglePerson, IGoogleSignIn } from "./interface";
import { googleSignInService } from "./service";

// The end of a trip to Google (19 §D1, correction 3). Minutes may have gone
// by since the return, so each way out decides again, inside its own
// transaction, from what is true then. What the return saw is only what the
// page showed.
class GoogleFinishService {
  public personOf(record: IGoogleSignIn): IGooglePerson {
    return { sub: record.sub!, email: record.email!, firstName: record.firstName, lastName: record.lastName };
  }

  // Rows 1, 8 and 9: their own company.
  public async newCompany(req: Request, record: IGoogleSignIn, input: IFinishCompanyInput): Promise<IGoogleFinished> {
    const person = this.personOf(record);
    const firstName = person.firstName ?? input.firstName;
    const lastName = person.lastName ?? input.lastName;
    if (!firstName) throw new AppError(400, "First name is required.");
    if (!lastName) throw new AppError(400, "Last name is required.");

    return this.decidedAgain(() =>
      transactionUtil.run<IGoogleFinished>(async (session) => {
        if (await googleSignInService.alreadyFinished(record._id, session)) return { again: true };
        const decision = await googleSignInService.decide(person, session);
        if (decision.page !== GooglePage.NewCompany && decision.page !== GooglePage.Invited) return { changed: decision };

        // Still unfinished at this moment: the removal itself asks for that.
        if (decision.unfinished && !(await unverifiedAccountService.remove(decision.unfinished, UnverifiedRemovalReason.TakenOver, session))) throw new LockConflictError("The sign-up was just finished");

        const { user, organization } = await createCompanyWithOwner(
          input,
          { firstName, lastName, email: person.email, status: UserStatus.Active, emailVerified: true, googleSub: person.sub, googleEmail: person.email, googleJoinedAt: new Date(), lastLoginAt: new Date() },
          session,
          [AuditAction.UserEmailVerified, AuditAction.UserGoogleJoined, AuditAction.UserLoggedIn]
        );
        const started = await authService.createSession(req, SessionPrincipalType.User, user._id, organization._id, session);
        await googleSignInService.markFinished(record._id, started, session);
        return { in: { user, organization, started } };
      })
    );
  }

  // Row 2: the password was right a moment ago. `user` has its hash loaded:
  // the join only goes through while that is still the password.
  public async join(req: Request, record: IGoogleSignIn, user: IUser): Promise<IGoogleFinished> {
    const person = this.personOf(record);
    return this.decidedAgain(() =>
      requestContext.runInOrganization(
        user.organizationId,
        () =>
          transactionUtil.run<IGoogleFinished>(async (session) => {
            if (await googleSignInService.alreadyFinished(record._id, session)) return { again: true };
            const organization = await organizationService.findById(user.organizationId, session);
            const joined = organization?.status === OrganizationStatus.Active ? await userService.joinGoogle(user._id, person, session, { passwordHash: user.passwordHash, lastLoginAt: new Date() }) : null;
            if (!joined) return { changed: await googleSignInService.decide(person, session) };

            const started = await authService.createSession(req, SessionPrincipalType.User, user._id, user.organizationId, session);
            await auditEventService.recordMany(
              [AuditAction.UserGoogleJoined, AuditAction.UserLoggedIn].map((action) => ({ action, entity: AuditEntity.User, entityId: user._id })),
              session
            );
            await googleSignInService.markFinished(record._id, started, session);
            return { in: { user: joined, organization: organization!, started } };
          }),
        { actorType: ActorType.User, actorId: user._id }
      )
    );
  }

  // Joining from Settings (10b): the person proved themselves with the
  // password when it started; their sign-in must still be live.
  public async joinFromSettings(record: IGoogleSignIn, person: IGooglePerson): Promise<IUserWithOrganization | GooglePage> {
    const principal = await userService.loadSessionPrincipal(record.joinUserId!, record.joinSessionId!);
    const { user, organization } = principal ?? {};
    if (!principal?.sessionLive || !user || !organization || organization.status !== OrganizationStatus.Active) return GooglePage.StartAgain;
    try {
      return await requestContext.runInOrganization(
        user.organizationId,
        () =>
          transactionUtil.run(async (session) => {
            const joined = await userService.joinGoogle(user._id, person, session);
            if (!joined) return GooglePage.StartAgain;
            await auditEventService.record({ action: AuditAction.UserGoogleJoined, entity: AuditEntity.User, entityId: user._id }, session);
            return { user: joined, organization };
          }),
        { actorType: ActorType.User, actorId: user._id }
      );
    } catch (error) {
      // The database allows one person per Google account.
      if (isDuplicateKeyError(error)) return GooglePage.TakenByAnother;
      throw error;
    }
  }

  // The same finish sent again, because its answer was lost: in again, if
  // that person still may be and hasn't signed out since.
  public async again(req: Request, record: IGoogleSignIn): Promise<(IUserWithOrganization & { started: IStartedSession }) | null> {
    const finished = await GoogleSignIn.findById(record._id).select("finishedUserId finishedSessionId").lean();
    const principal = finished?.finishedUserId ? await userService.loadSessionPrincipal(finished.finishedUserId, finished.finishedSessionId) : null;
    if (!principal?.sessionLive) return null;
    return this.signIn(req, principal);
  }

  // A joined Owner: a session, or null when they may not come in.
  public async signIn(req: Request, { user, organization }: IUserWithOrganization) {
    if (!organization || organization.status !== OrganizationStatus.Active || user.status !== UserStatus.Active || user.role !== Role.OwnerAdmin) return null;
    const started = await requestContext.runInOrganization(
      user.organizationId,
      async () => {
        const [issued] = await Promise.all([
          authService.createSession(req, SessionPrincipalType.User, user._id, user.organizationId),
          userService.recordLogin(user),
          auditEventService.record({ action: AuditAction.UserLoggedIn, entity: AuditEntity.User, entityId: user._id }),
        ]);
        return issued;
      },
      { actorType: ActorType.User, actorId: user._id }
    );
    return { user, organization, started };
  }

  // Somebody else took the email or the Google account in the same moment:
  // the database refused the second, and now it can be read.
  private async decidedAgain(finish: () => Promise<IGoogleFinished>): Promise<IGoogleFinished> {
    try {
      return await finish();
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      return finish();
    }
  }
}

export const googleFinishService = new GoogleFinishService();

