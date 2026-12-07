import config from "../config";
import { AiAlertScope, AiLimitLevel } from "./enum";
import { IAiLimit } from "./interface";
import { AiSpendAlert } from "./alertEntity";
import { aiRunService, monthRange } from "../aiRun/service";
import { IOrganization } from "../organization/interface";
import { PlatformAdmin } from "../platformAdmin/entity";
import { PlatformAdminStatus } from "../platformAdmin/enum";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity, AuditScope } from "../auditEvent/enum";
import { ActorType } from "../utils/enum";
import { isDuplicateKeyError } from "../utils/error";
import { sendEmail } from "../utils/email";
import { getAiSpendAlertTemplate } from "../utils/template";
import Logging from "../utils/loggin";

export const formatUsd = (micro: number) => `USD ${(micro / 1_000_000).toFixed(2)}`;

// How close spend is to a limit. A limit of 0 means no AI at all.
export const limitOf = (spentMicroUsd: number, allowanceMicroUsd: number): IAiLimit => {
  const percent = allowanceMicroUsd > 0 ? Math.floor((spentMicroUsd * 100) / allowanceMicroUsd) : 100;
  const level = percent >= 100 ? AiLimitLevel.Reached : percent >= config.ai.warnAtPercent ? AiLimitLevel.Warning : AiLimitLevel.Ok;
  return { allowanceMicroUsd, spentMicroUsd, percent, level };
};

export const allowanceOf = (organization: Pick<IOrganization, "ai">) =>
  organization.ai?.monthlyAllowanceMicroUsd ?? config.ai.pilotMonthlyAllowanceMicroUsd;

class AiLimitService {
  // Read in the organisation's own context (the tenant plugin scopes it).
  public async organization(organization: Pick<IOrganization, "ai">, at = new Date()) {
    return limitOf(await aiRunService.organizationSpend(at), allowanceOf(organization));
  }

  public async platform(at = new Date()) {
    return limitOf(await aiRunService.platformSpend(at), config.ai.platformMonthlyCapMicroUsd);
  }

  /**
   * After a run is metered: record the first crossing of 80% and of 100% this
   * month, for the organisation and for the platform. The platform's go to
   * every active platform admin by email and to the platform log; the
   * organisation's to its audit log (its usage screen shows the warning).
   * Never throws: an alert that fails is logged, the run stands.
   */
  public async alertOnCrossing(organization: Pick<IOrganization, "_id" | "name" | "ai">) {
    try {
      const [own, platform] = await Promise.all([this.organization(organization), this.platform()]);
      const { key: month } = monthRange();
      for (const level of [AiLimitLevel.Warning, AiLimitLevel.Reached]) {
        if (this.reached(own.level, level)) await this.raise(AiAlertScope.Organization, month, level, own, organization);
        if (this.reached(platform.level, level)) await this.raise(AiAlertScope.Platform, month, level, platform);
      }
    } catch (error) {
      Logging.error(`AI spend alert failed: ${(error as Error).message}`);
    }
  }

  private reached(current: AiLimitLevel, level: AiLimitLevel) {
    return current === AiLimitLevel.Reached || current === level;
  }

  private async raise(scope: AiAlertScope, month: string, level: AiLimitLevel, limit: IAiLimit, organization?: Pick<IOrganization, "_id" | "name">) {
    let alert;
    try {
      alert = await AiSpendAlert.create({
        scope,
        organizationId: scope === AiAlertScope.Organization ? organization!._id : undefined,
        month,
        level,
        spentMicroUsd: limit.spentMicroUsd,
        limitMicroUsd: limit.allowanceMicroUsd,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) return; // already raised this month
      throw error;
    }

    const action = level === AiLimitLevel.Reached ? AuditAction.AiUsageLimitReached : AuditAction.AiUsageWarning;
    const details = { month, percent: limit.percent, spentMicroUsd: limit.spentMicroUsd, limitMicroUsd: limit.allowanceMicroUsd };
    if (scope === AiAlertScope.Organization) {
      await auditEventService.record({ scope: AuditScope.Organization, organizationId: organization!._id, actorType: ActorType.System, action, entity: AuditEntity.AiUsage, entityId: alert._id, details });
      return;
    }

    await auditEventService.record({ scope: AuditScope.Platform, actorType: ActorType.System, action, entity: AuditEntity.AiUsage, entityId: alert._id, details });
    const admins = await PlatformAdmin.find({ status: PlatformAdminStatus.Active }).select("email firstName").lean();
    const reached = level === AiLimitLevel.Reached;
    for (const admin of admins) {
      sendEmail({
        receiverEmail: admin.email,
        subject: reached ? "Estapath AI is stopped: the platform's monthly cap is reached" : `Estapath AI has used ${limit.percent}% of the platform's monthly cap`,
        emailTemplate: getAiSpendAlertTemplate(admin.firstName, limit.percent, formatUsd(limit.spentMicroUsd), formatUsd(limit.allowanceMicroUsd), reached),
      }).catch((error) => Logging.error(`AI cap email to ${Logging.mask(admin.email)} failed: ${error.message}`));
    }
  }
}

export const aiLimitService = new AiLimitService();
