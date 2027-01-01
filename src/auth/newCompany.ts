import { ClientSession } from "mongoose";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { marketConfig } from "../config/market";
import { OrganizationCreatedVia } from "../organization/enum";
import { organizationService } from "../organization/service";
import { Role } from "../user/enum";
import { userService } from "../user/service";
import { ActorType } from "../utils/enum";
import { requestContext } from "../utils/requestContext";
import { ICompanyInput, INewOwner } from "./interface";

// A company that signs itself up, and its first Owner: made together, by
// email and password or by Google. `more`: what else happened to the person,
// for the activity log.
export const createCompanyWithOwner = async (company: ICompanyInput, owner: INewOwner, session: ClientSession, more: AuditAction[] = []) => {
  const market = marketConfig.get(company.country)!;
  const organization = await organizationService.createOrganization(
    {
      name: company.organizationName,
      country: market.country,
      currency: company.currency,
      timezone: company.timezone,
      locale: market.locale,
      createdVia: OrganizationCreatedVia.SelfSignup,
      setup: { startedAt: new Date() },
    },
    session
  );

  const user = await requestContext.runInOrganization(organization._id, async () => {
    const created = await userService.createUser({ ...owner, organizationId: organization._id, role: Role.OwnerAdmin }, session);
    const by = { actorType: ActorType.User, actorId: created._id };
    await auditEventService.recordMany(
      [
        {
          ...by,
          action: AuditAction.OrganizationCreated,
          entity: AuditEntity.Organization,
          entityId: organization._id,
          details: { country: organization.country, currency: organization.currency, timezone: organization.timezone },
        },
        ...[AuditAction.UserSignedUp, ...more].map((action) => ({ ...by, action, entity: AuditEntity.User, entityId: created._id })),
      ],
      session
    );
    return created;
  });
  return { organization, user };
};
