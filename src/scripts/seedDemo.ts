import "./entities";
import { marketConfig } from "../config/market";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import Logging from "../utils/loggin";
import { organizationService } from "../organization/service";
import { OrganizationCreatedVia } from "../organization/enum";
import { userService } from "../user/service";
import { UserStatus } from "../user/enum";
import { platformAdminService } from "../platformAdmin/service";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { ISeedOrganization } from "./interface";
import { SEED_ORGANIZATIONS, SEED_PLATFORM_ADMINS } from "./seedData";

// Idempotent: an organisation whose first user already exists is skipped.
const seedOrganization = async ({ name, country, users }: ISeedOrganization, password: string) => {
  if (await userService.emailExists(users[0].email)) {
    Logging.info(`Seed: ${name} already exists`);
    return;
  }

  const market = marketConfig.get(country)!;
  await transactionUtil.run(async (session) => {
    const organization = await organizationService.createOrganization(
      {
        name,
        country: market.country,
        currency: market.currency,
        timezone: market.timezone,
        locale: market.locale,
        createdVia: OrganizationCreatedVia.Seed,
      },
      session
    );

    await requestContext.runInOrganization(organization._id, async () => {
      for (const user of users) {
        await userService.createUser(
          { ...user, organizationId: organization._id, password, status: UserStatus.Active, emailVerified: true },
          session
        );
      }
      await auditEventService.record(
        { action: AuditAction.OrganizationCreated, entity: AuditEntity.Organization, entityId: organization._id, details: { createdVia: OrganizationCreatedVia.Seed } },
        session
      );
    });
  });
  Logging.info(`Seed: created ${name} with ${users.map((u) => u.email).join(", ")}`);
};

// Demo organisations, users and platform admins, all with one password.
// Used by npm run seed and by the end-to-end memory server.
export const seedDemoData = (password: string) =>
  requestContext.runAsPlatform(async () => {
    for (const organization of SEED_ORGANIZATIONS) await seedOrganization(organization, password);

    for (const admin of SEED_PLATFORM_ADMINS) {
      if (await platformAdminService.findByEmail(admin.email)) continue;
      await platformAdminService.createPlatformAdmin({ ...admin, password });
      Logging.info(`Seed: created platform admin ${admin.email}`);
    }
  });
