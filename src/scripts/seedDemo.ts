import "./entities";
import { Types } from "mongoose";
import { authUtil } from "../utils/auth";
import { marketConfig } from "../config/market";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import Logging from "../utils/loggin";
import { organizationService } from "../organization/service";
import { OrganizationCreatedVia } from "../organization/enum";
import { userService } from "../user/service";
import { IUser } from "../user/interface";
import { UserStatus } from "../user/enum";
import { platformAdminService } from "../platformAdmin/service";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { estateService } from "../estate/service";
import { unitService } from "../unit/service";
import { paymentPlanService } from "../paymentPlan/service";
import { propertyInfoService } from "../propertyInfo/service";
import { IPropertyInfoContent } from "../propertyInfo/interface";
import { ISeedOrganization } from "./interface";
import { SEED_ORGANIZATIONS, SEED_PLATFORM_ADMINS } from "./seedData";
import { SEED_ESTATES } from "./seedEstates";
import { seedPipeline } from "./seedPipeline";
import { seedSales } from "./seedSales";

// Idempotent: an organisation whose first user already exists is skipped.
const seedOrganization = async ({ name, country, users }: ISeedOrganization, password: string) => {
  if (await userService.emailExists(users[0].email)) {
    Logging.info(`Seed: ${name} already exists`);
    return;
  }

  const market = marketConfig.get(country)!;
  const passwordHash = await authUtil.hashPassword(password);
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
          { ...user, organizationId: organization._id, passwordHash, status: UserStatus.Active, emailVerified: true },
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

// Phase 2: the first organisation's estates with their units, payment plans
// and property information, created by its owner. Idempotent per estate (an
// estate whose name exists is skipped), so it also fills an existing database.
const seedEstates = async ({ name, users }: ISeedOrganization) => {
  const organization = await organizationService.findByName(name);
  if (!organization) return;

  await requestContext.runInOrganization(organization._id, async () => {
    const owner = (await userService.listTeam()).find((user) => user.email === users[0].email);
    if (!owner) return;
    const { currency } = organization;

    for (const seed of SEED_ESTATES) {
      if (await estateService.nameTaken(seed.estate.name)) continue;
      await transactionUtil.run(async (session) => {
        const estate = await estateService.createEstate({ ...seed.estate, createdBy: owner._id }, session);
        for (const unit of seed.units) {
          await unitService.createUnit({ ...unit, estateId: estate._id, currency, createdBy: owner._id }, session);
        }
        const planIds = new Map<string, Types.ObjectId>();
        for (const plan of seed.plans) {
          const created = await paymentPlanService.createPlan({ ...plan, estateId: estate._id, currency, createdBy: owner._id }, session);
          planIds.set(plan.name, created._id);
        }
        const draft = await propertyInfoService.createDraft(estate._id, owner._id, session);
        const content: IPropertyInfoContent = {
          ...seed.info,
          prices: seed.info.prices.map((price) => ({ ...price, currency })),
          extraFees: seed.info.extraFees.map((fee) => ({ ...fee, currency })),
          paymentPlans: seed.info.paymentPlans.map((line) => ({ paymentPlanId: planIds.get(line.planName)!, summary: line.summary })),
          photos: [],
          videos: [],
        };
        await propertyInfoService.updateDraft(draft, content, session);
        if (seed.approve) await propertyInfoService.approve(draft, owner._id, session);
      });
      Logging.info(`Seed: added ${seed.estate.name} to ${name} (${seed.approve ? "approved information" : "draft only"})`);
    }
  });
};

// Phase 3: the first organisation's campaigns and 20 buyers (spec §11).
const seedBuyersAndCampaigns = async ({ name, users }: ISeedOrganization) => {
  const organization = await organizationService.findByName(name);
  if (!organization) return;
  const team = await requestContext.runInOrganization(organization._id, async () => await userService.listTeam());
  await seedPipeline(organization, team as unknown as IUser[], users[0].email);
};

// Phase 4: sales in every state and payments in every status (spec §11).
const seedMoney = async ({ name, users }: ISeedOrganization) => {
  const organization = await organizationService.findByName(name);
  if (!organization) return;
  const team = await requestContext.runInOrganization(organization._id, async () => await userService.listTeam());
  await seedSales(organization, team as unknown as IUser[], users[0].email);
};

// Demo organisations, users and platform admins, all with one password.
// Used by npm run seed and by the end-to-end memory server.
export const seedDemoData = (password: string) =>
  requestContext.runAsPlatform(async () => {
    for (const organization of SEED_ORGANIZATIONS) await seedOrganization(organization, password);
    await seedEstates(SEED_ORGANIZATIONS[0]);
    await seedBuyersAndCampaigns(SEED_ORGANIZATIONS[0]);
    await seedMoney(SEED_ORGANIZATIONS[0]);

    for (const admin of SEED_PLATFORM_ADMINS) {
      if (await platformAdminService.findByEmail(admin.email)) continue;
      await platformAdminService.createPlatformAdmin({ ...admin, password });
      Logging.info(`Seed: created platform admin ${admin.email}`);
    }
  });
