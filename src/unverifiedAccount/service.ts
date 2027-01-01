import { ClientSession } from "mongoose";
import config from "../config";
import { ActorType } from "../utils/enum";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import Logging from "../utils/loggin";
import { userService } from "../user/service";
import { UserStatus } from "../user/enum";
import { IUser } from "../user/interface";
import { invitationService } from "../invitation/service";
import { sessionService } from "../session/service";
import { organizationService } from "../organization/service";
import { OrganizationCreatedVia } from "../organization/enum";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity, AuditScope } from "../auditEvent/enum";
import { UnverifiedRemovalReason } from "./enum";
import { ISweepResult, IUnverifiedAccount } from "./interface";

const HOUR_MS = 60 * 60 * 1000;
const SWEEP_BATCH = 500;

// QA2 answer 7. Sign-ups nobody verified: a new sign-up may take the email
// over after 24 hours, and a daily job removes them after 7 days. Their
// audit events are kept.
class UnverifiedAccountService {
  public takeoverCutoff(now = new Date()) {
    return new Date(now.getTime() - config.auth.unverifiedTakeoverHours * HOUR_MS);
  }

  public retentionCutoff(now = new Date()) {
    return new Date(now.getTime() - config.auth.unverifiedRetentionDays * 24 * HOUR_MS);
  }

  // An unverified sign-up older than the cut-off: a new sign-up with the
  // same email may replace it. Decided from the account sign-up already read.
  public isReplaceable(user: Pick<IUser, "status" | "emailVerified" | "createdAt">, now = new Date()) {
    return user.status === UserStatus.PendingVerification && !user.emailVerified && user.createdAt <= this.takeoverCutoff(now);
  }

  // Removes the person, and their organisation when nobody else is in it and
  // it came from self sign-up. Recorded in the platform log. False, and
  // nothing removed, when it was verified in the meantime.
  public async remove(user: IUnverifiedAccount, reason: UnverifiedRemovalReason, session: ClientSession): Promise<boolean> {
    const organization = await organizationService.findById(user.organizationId, session);

    const organizationEmpty = await requestContext.runInOrganization(
      user.organizationId,
      async () => {
        if (!(await userService.deleteUnfinished(user._id, session))) return null;
        const empty = (await userService.countUsers(session)) === 0;
        if (empty) await invitationService.deleteAll(session);
        return empty;
      },
      { actorType: ActorType.System, actorId: undefined }
    );
    if (organizationEmpty === null) return false;
    await sessionService.deleteAllForPrincipal(user._id, session);

    const removeOrganization = Boolean(organization) && organizationEmpty && organization!.createdVia === OrganizationCreatedVia.SelfSignup;
    if (removeOrganization) await organizationService.deleteOrganization(user.organizationId, session);

    await auditEventService.record(
      {
        scope: AuditScope.Platform,
        actorType: ActorType.System,
        action: AuditAction.UnverifiedAccountRemoved,
        entity: AuditEntity.User,
        entityId: user._id,
        details: {
          reason,
          organizationId: String(user.organizationId),
          organizationName: organization?.name,
          organizationRemoved: removeOrganization,
        },
      },
      session
    );
    return true;
  }

  // The daily job: every unverified sign-up past retention, one transaction
  // each, so one failure does not stop the rest.
  public async sweep(now = new Date()): Promise<ISweepResult> {
    const result: ISweepResult = { removed: 0, failed: 0 };
    const cutoff = this.retentionCutoff(now);

    for (;;) {
      const users = await userService.findExpiredUnverified(cutoff, SWEEP_BATCH);
      if (users.length === 0) break;
      for (const user of users) {
        try {
          if (await transactionUtil.run((session) => this.remove(user, UnverifiedRemovalReason.Expired, session))) result.removed += 1;
        } catch (error) {
          result.failed += 1;
          Logging.error(`Unverified clean-up failed for user ${String(user._id)}: ${(error as Error).message}`);
        }
      }
      if (users.length < SWEEP_BATCH || result.failed > 0) break;
    }
    return result;
  }
}

export const unverifiedAccountService = new UnverifiedAccountService();
