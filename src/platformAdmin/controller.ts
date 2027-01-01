import { Request, Response } from "express";
import { ClientSession, Types } from "mongoose";
import { CustomRequest, IQueryId } from "../utils/interface";
import { ActorType, CookieName, MessageResponse, RequestSource } from "../utils/enum";
import { AppError } from "../utils/error";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import { sendInvitationMail } from "../utils/email";
import config from "../config";
import { marketConfig } from "../config/market";
import { platformAdminService } from "./service";
import { PlatformAdminStatus } from "./enum";
import {
  IAiAllowanceInput,
  IListOrganizationsQuery,
  IPlatformAiHealth,
  IPlatformCreateOrganizationInput,
  IPlatformLoginInput,
  IPlatformOrganizationRow,
  ISuspendOrganizationInput,
} from "./interface";
import { authService } from "../auth/service";
import { sessionService } from "../session/service";
import { RefreshOutcome, SessionPrincipalType, SessionRevokedReason } from "../session/enum";
import { organizationService } from "../organization/service";
import { OrganizationCreatedVia, OrganizationStatus } from "../organization/enum";
import { userService } from "../user/service";
import { Role } from "../user/enum";
import { ROLE_LABELS } from "../user/constants";
import { invitationService } from "../invitation/service";
import { supportAccessService } from "../supportAccess/service";
import { aiRunService, monthRange } from "../aiRun/service";
import { aiLimitService, allowanceOf } from "../ai/limits";
import { usdToMicro } from "../llm/pricing";
import { AiPlan } from "../organization/enum";
import { Organization } from "../organization/entity";
import { healthService } from "../health/service";
import { auditEventService } from "../auditEvent/service";
import { authThrottleService } from "../authThrottle/service";
import { AuthThrottleAction } from "../authThrottle/enum";
import { AuditAction, AuditEntity, AuditScope } from "../auditEvent/enum";
import { IAuditEventPage, IListAuditEventsQuery } from "../auditEvent/interface";
import { IOrganization } from "../organization/interface";

const PAGE_SIZE = 25;

class PlatformAdminController {
  // ── Auth: own cookies, secret and session type ──

  public async login(req: Request, res: Response) {
    const { email, password }: IPlatformLoginInput = req.body;

    const locked = await authThrottleService.lockedFor(AuthThrottleAction.PlatformSignIn, email);
    if (locked) return authThrottleService.lockedResponse(res, AuthThrottleAction.PlatformSignIn, locked);

    const admin = await platformAdminService.findByEmail(email, true);
    const passwordMatches = await authUtil.comparePassword(password, admin?.passwordHash);

    if (!admin || !passwordMatches || admin.status !== PlatformAdminStatus.Active) {
      const nowLocked = await authThrottleService.record(AuthThrottleAction.PlatformSignIn, email);
      if (nowLocked) return authThrottleService.lockedResponse(res, AuthThrottleAction.PlatformSignIn, nowLocked);
      throw new AppError(401, "Email or password is incorrect.");
    }

    await authThrottleService.clear(AuthThrottleAction.PlatformSignIn, email);

    await authService.startSession(req, res, SessionPrincipalType.PlatformAdmin, admin._id);
    await platformAdminService.recordLogin(admin);
    await requestContext.runAsPlatform(
      () =>
        auditEventService.record({
          scope: AuditScope.Platform,
          action: AuditAction.PlatformAdminLoggedIn,
          entity: AuditEntity.PlatformAdmin,
          entityId: admin._id,
        }),
      admin._id
    );

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Login successful.",
      data: { admin: platformAdminService.toPublic(admin) },
    });
  }

  public async refresh(req: Request, res: Response) {
    const presented = req.cookies?.[CookieName.PlatformRefreshToken];
    const result = presented
      ? await sessionService.rotate(presented, SessionPrincipalType.PlatformAdmin)
      : { outcome: RefreshOutcome.Invalid };

    if (result.outcome === RefreshOutcome.Concurrent) {
      throw new AppError(409, "Session was just refreshed. Retry the request.", MessageResponse.Conflict);
    }

    const issued = result.issued;
    if (!issued || !(await platformAdminService.isActive(issued.session.principalId))) {
      authUtil.clearSessionCookies(res, SessionPrincipalType.PlatformAdmin);
      throw new AppError(401, "Session expired. Please sign in again.");
    }

    const accessToken = authUtil.generateAccessToken({
      sub: String(issued.session.principalId),
      sid: String(issued.session._id),
      typ: SessionPrincipalType.PlatformAdmin,
    });
    authUtil.setSessionCookies(res, SessionPrincipalType.PlatformAdmin, { accessToken, refreshToken: issued.refreshToken });

    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Session refreshed.", data: null });
  }

  public async logout(req: Request, res: Response) {
    const presented = req.cookies?.[CookieName.PlatformRefreshToken];
    if (presented) await sessionService.revokeByRefreshToken(presented, SessionRevokedReason.Logout);
    authUtil.clearSessionCookies(res, SessionPrincipalType.PlatformAdmin);
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Logged out.", data: null });
  }

  public async me(req: CustomRequest, res: Response) {
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Account fetched successfully.",
      data: { admin: platformAdminService.toPublic(req.platformAdmin!) },
    });
  }

  // ── Organisations ──

  public async listOrganizations(req: CustomRequest, res: Response) {
    const query = utils.input<IListOrganizationsQuery>(res, RequestSource.Query);
    const page = Math.max(1, Number(query.page) || 1);
    const search = String(query.search ?? "").trim();
    const { organizations, total } = await organizationService.listOrganizations(PAGE_SIZE, (page - 1) * PAGE_SIZE, search);
    const ids = organizations.map((organization) => organization._id);
    const [counts, spend] = await Promise.all([userService.countUsersByOrganization(ids), aiRunService.spendByOrganization(ids)]);
    const usersByOrganization = new Map(counts.map((row) => [String(row._id), row.users]));

    const rows: IPlatformOrganizationRow[] = organizations.map((organization) => ({
      ...organizationService.toPublic(organization),
      users: usersByOrganization.get(String(organization._id)) ?? 0,
      hasFirstHour: Boolean(organization.setup),
      ai: { plan: organization.ai?.plan ?? AiPlan.Pilot, allowanceMicroUsd: allowanceOf(organization), spentMicroUsd: spend.get(String(organization._id)) ?? 0 },
    }));

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Organisations fetched successfully.",
      data: { organizations: rows, total, page, pageSize: PAGE_SIZE },
    });
  }

  // 19 §F2: how long a new company took, in times only.
  public async firstHour(_req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const organization = await organizationService.findById(id);
    if (!organization) throw new AppError(404, "Organisation not found.");
    if (!organization.setup) throw new AppError(404, "This company was made before Estapath measured the first hour.");

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "First hour fetched successfully.",
      data: { firstHour: await platformAdminService.firstHour(organization) },
    });
  }

  // Creates the organisation and emails its owner an invitation to set a password.
  public async createOrganization(req: CustomRequest, res: Response) {
    const body: IPlatformCreateOrganizationInput = req.body;
    const market = marketConfig.get(body.country)!;
    const admin = req.platformAdmin!;

    if (await userService.emailExists(body.ownerEmail)) {
      throw new AppError(409, "This email already has an Estapath account.");
    }

    const { organization, invitation, token } = await transactionUtil.run(async (session) => {
      const created = await organizationService.createOrganization(
        {
          name: body.name,
          country: market.country,
          currency: body.currency ?? market.currency,
          timezone: body.timezone ?? market.timezone,
          locale: market.locale,
          createdVia: OrganizationCreatedVia.PlatformAdmin,
          createdByPlatformAdminId: admin._id,
          setup: { startedAt: new Date() },
        },
        session
      );

      const result = await requestContext.runInOrganization(
        created._id,
        async () => {
          const issued = await invitationService.createInvitation(
            {
              organizationId: created._id,
              email: body.ownerEmail,
              firstName: body.ownerFirstName || undefined,
              role: Role.OwnerAdmin,
              invitedByPlatformAdminId: admin._id,
            },
            session
          );
          await auditEventService.record(
            {
              action: AuditAction.OrganizationCreated,
              entity: AuditEntity.Organization,
              entityId: created._id,
              details: { createdVia: OrganizationCreatedVia.PlatformAdmin },
            },
            session
          );
          return { organization: created, ...issued };
        },
        { actorType: ActorType.PlatformAdmin, actorId: admin._id }
      );

      // Also in the platform log (QA2 answer 3).
      await this.recordPlatformEvent(admin._id, AuditAction.OrganizationCreated, created, session, {
        createdVia: OrganizationCreatedVia.PlatformAdmin,
        ownerEmail: body.ownerEmail,
      });
      return result;
    });

    sendInvitationMail({
      email: invitation.email,
      organizationName: organization.name,
      inviterName: `The ${config.app.brandName} team`,
      roleLabel: ROLE_LABELS[Role.OwnerAdmin],
      acceptUrl: invitationService.acceptUrl(token),
      expiresInDays: config.auth.invitationTtlDays,
    });

    return utils.customResponse({
      status: 201,
      res,
      message: MessageResponse.Success,
      description: `Organisation created. ${invitation.email} was invited as owner.`,
      data: { organization: organizationService.toPublic(organization) },
    });
  }

  public async suspendOrganization(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { reason }: ISuspendOrganizationInput = req.body;
    const organization = await this.setOrganizationStatus(req, id, OrganizationStatus.Suspended, reason);

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Organisation suspended.",
      data: { organization: organizationService.toPublic(organization) },
    });
  }

  public async reactivateOrganization(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const organization = await this.setOrganizationStatus(req, id, OrganizationStatus.Active);

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Organisation reactivated.",
      data: { organization: organizationService.toPublic(organization) },
    });
  }

  public async systemHealth(_req: CustomRequest, res: Response) {
    const [health, limit] = await Promise.all([healthService.report(), aiLimitService.platform()]);
    const ai: IPlatformAiHealth = {
      month: monthRange().key,
      provider: config.ai.provider,
      spentMicroUsd: limit.spentMicroUsd,
      capMicroUsd: limit.allowanceMicroUsd,
      percent: limit.percent,
      level: limit.level,
      warnAtPercent: config.ai.warnAtPercent,
    };
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "System health fetched successfully.",
      data: { health, ai },
    });
  }

  // One organisation's monthly AI allowance (owner's decision: Pilot plan,
  // USD 25 by default, editable per organisation by a platform admin).
  public async setAiAllowance(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { monthlyAllowanceUsd }: IAiAllowanceInput = req.body;
    const existing = await organizationService.findById(id);
    if (!existing) throw new AppError(404, "Organisation not found.");
    const before = allowanceOf(existing);
    const after = usdToMicro(monthlyAllowanceUsd);

    const organization = await transactionUtil.run(async (session) => {
      const updated = await Organization.findByIdAndUpdate(existing._id, { $set: { "ai.plan": existing.ai?.plan ?? AiPlan.Pilot, "ai.monthlyAllowanceMicroUsd": after } }, { returnDocument: "after", runValidators: true, session });
      const details = { fromMicroUsd: before, toMicroUsd: after };
      await auditEventService.record(
        {
          scope: AuditScope.Organization,
          organizationId: existing._id,
          actorType: ActorType.PlatformAdmin,
          actorId: req.platformAdminId,
          action: AuditAction.OrganizationAiAllowanceChanged,
          entity: AuditEntity.Organization,
          entityId: existing._id,
          details,
        },
        session
      );
      await this.recordPlatformEvent(req.platformAdminId!, AuditAction.OrganizationAiAllowanceChanged, existing, session, details);
      return updated!;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: `AI allowance set to USD ${monthlyAllowanceUsd.toFixed(2)} a month.`,
      data: { organization: organizationService.toPublic(organization), ai: { plan: organization.ai?.plan ?? AiPlan.Pilot, allowanceMicroUsd: allowanceOf(organization) } },
    });
  }

  // The platform log, newest first, a page at a time.
  public async platformAuditEvents(_req: CustomRequest, res: Response) {
    const query = utils.input<IListAuditEventsQuery>(res, RequestSource.Query);
    const { events, nextCursor } = await auditEventService.listPlatformEvents(query);
    const data: IAuditEventPage = { events: await auditEventService.withNames(events, false), nextCursor };

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Platform audit log fetched successfully.",
      data,
    });
  }

  // ── Support access (Q17): only with a live grant naming this admin ──

  public async listMyGrants(req: CustomRequest, res: Response) {
    const grants = await supportAccessService.listActiveForAdmin(req.platformAdminId!);
    const names = await organizationService.namesByIds(grants.map((grant) => grant.organizationId));
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Your support grants.",
      data: {
        grants: grants.map((grant) => ({
          ...supportAccessService.toPublic(grant),
          organizationName: names.get(String(grant.organizationId)),
        })),
      },
    });
  }

  // Read-only: the request runs as the organisation with writes blocked, and
  // is recorded in the organisation's audit log.
  public async supportViewTeam(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const admin = req.platformAdmin!;
    const organizationId = new Types.ObjectId(id);

    const team = await requestContext.runInOrganization(
      organizationId,
      async () => {
        const grant = await supportAccessService.findActiveForAdmin(admin._id);
        if (!grant) throw new AppError(403, "No active support access for this organisation.");

        await auditEventService.record({
          action: AuditAction.SupportAccessRequest,
          entity: AuditEntity.SupportAccess,
          entityId: grant._id,
          details: { platformAdminId: String(admin._id), path: req.originalUrl, method: req.method },
        });

        const users = await userService.listTeam();
        return users.map((user) => userService.toPublic(user));
      },
      { actorType: ActorType.PlatformAdmin, actorId: admin._id, readOnly: true }
    );

    // Staff see every support view in the platform log too.
    const organization = await organizationService.findById(organizationId);
    if (organization) {
      await this.recordPlatformEvent(admin._id, AuditAction.SupportAccessRequest, organization, undefined, { view: "team" });
    }

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Team fetched under support access.",
      data: { users: team },
    });
  }

  private async setOrganizationStatus(req: CustomRequest, id: string, status: OrganizationStatus, reason?: string) {
    const existing = await organizationService.findById(id);
    if (!existing) throw new AppError(404, "Organisation not found.");

    return transactionUtil.run(async (session) => {
      const updated = await organizationService.setStatus(existing._id, status, reason, session);
      await auditEventService.record(
        {
          scope: AuditScope.Organization,
          organizationId: existing._id,
          actorType: ActorType.PlatformAdmin,
          actorId: req.platformAdminId,
          action: status === OrganizationStatus.Suspended ? AuditAction.OrganizationSuspended : AuditAction.OrganizationReactivated,
          entity: AuditEntity.Organization,
          entityId: existing._id,
          details: reason ? { reason } : undefined,
        },
        session
      );
      // Also in the platform log (QA2 answer 3).
      await this.recordPlatformEvent(
        req.platformAdminId!,
        status === OrganizationStatus.Suspended ? AuditAction.OrganizationSuspended : AuditAction.OrganizationReactivated,
        existing,
        session,
        reason ? { reason } : {}
      );
      return updated!;
    });
  }

  // A platform event about one organisation: it names the organisation in its
  // details, since platform events have no organisationId.
  private async recordPlatformEvent(
    platformAdminId: Types.ObjectId,
    action: AuditAction,
    organization: Pick<IOrganization, "_id" | "name">,
    session?: ClientSession,
    details: Record<string, unknown> = {}
  ) {
    await auditEventService.record(
      {
        scope: AuditScope.Platform,
        actorType: ActorType.PlatformAdmin,
        actorId: platformAdminId,
        action,
        entity: AuditEntity.Organization,
        entityId: organization._id,
        details: { organizationId: String(organization._id), organizationName: organization.name, ...details },
      },
      session
    );
  }
}

export const platformAdminController = new PlatformAdminController();
