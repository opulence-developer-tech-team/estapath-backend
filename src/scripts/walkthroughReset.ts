import "./entities";
import { Collection, Types } from "mongoose";
import { AppEnvironment } from "../config";
import { phoneUtil } from "../utils/phone";
import { Organization } from "../organization/entity";
import { OrganizationCreatedVia } from "../organization/enum";
import { User } from "../user/entity";
import { Session } from "../session/entity";
import { Invitation } from "../invitation/entity";
import { SupportAccessGrant } from "../supportAccess/entity";
import { AuditEvent } from "../auditEvent/entity";
import { Estate } from "../estate/entity";
import { Unit } from "../unit/entity";
import { PaymentPlan } from "../paymentPlan/entity";
import { PropertyInfoVersion } from "../propertyInfo/entity";
import { Buyer } from "../buyer/entity";
import { BuyerContact } from "../buyerContact/entity";
import { TimelineEvent } from "../timeline/entity";
import { Campaign } from "../campaign/entity";
import { LinkClick, TrackedLink } from "../trackedLink/entity";
import { BuyerAttribution } from "../buyerAttribution/entity";
import { Inspection } from "../inspection/entity";
import { SEED_ORGANIZATIONS } from "./seedData";
import { SEED_ESTATES } from "./seedEstates";
import { SEED_BUYERS, SEED_CAMPAIGNS } from "./seedPipeline.data";
import { WALKTHROUGH_RESET } from "./constants";
import { IResetCounts } from "./interface";

/**
 * The walkthrough reset (P3-FIX A3). Walkthroughs and end-to-end runs name
 * everything they create "QA …" (people get qa+… emails). In the seeded
 * demo organisations only, this removes those records and everything that
 * hangs off them; anything whose key is in the seed data is never touched,
 * whatever its name. Other organisations are never read.
 *
 * It goes straight to the collections: business records refuse hard
 * deletes through Mongoose (soft delete), and that rule is for the app,
 * not for clearing a test database.
 */

// Why the reset must not run here, or null when it may.
export const resetRefusal = (databaseName: string, env: AppEnvironment) => {
  if (env === AppEnvironment.PRODUCTION) return `Refused: NODE_ENV is production (database ${databaseName}).`;
  if (databaseName !== WALKTHROUGH_RESET.database) return `Refused: the database is ${databaseName}, not ${WALKTHROUGH_RESET.database}.`;
  return null;
};

const startsWithQa = { $regex: WALKTHROUGH_RESET.namePrefix };
const ids = (rows: { _id: Types.ObjectId }[]) => rows.map((row) => row._id);
const native = (model: { collection: Collection }) => model.collection;

// The seeded demo organisations: the seed's names, created by the seed.
export const demoOrganizationIds = async () =>
  ids(
    await native(Organization)
      .find({ name: { $in: SEED_ORGANIZATIONS.map((org) => org.name) }, createdVia: OrganizationCreatedVia.Seed }, { projection: { _id: 1 } })
      .toArray() as { _id: Types.ObjectId }[]
  );

// The seed's own keys: never removed, even if one were named "QA …".
const seededKeys = () => ({
  emails: SEED_ORGANIZATIONS.flatMap((org) => org.users.map((user) => user.email)),
  estates: SEED_ESTATES.map((seed) => seed.estate.name),
  refCodes: SEED_CAMPAIGNS.map((campaign) => campaign.refCode),
  phones: SEED_BUYERS.map((buyer) => phoneUtil.toE164(buyer.phone, "NG")).filter((phone): phone is string => Boolean(phone)),
});

const find = async (model: { collection: Collection }, filter: Record<string, unknown>) =>
  ids((await native(model).find(filter, { projection: { _id: 1 } }).toArray()) as { _id: Types.ObjectId }[]);

const remove = async (model: { collection: Collection }, filter: Record<string, unknown>) => (await native(model).deleteMany(filter)).deletedCount;

// Removes the walkthrough records of these organisations; returns what went.
export const removeWalkthroughRecords = async (organizationIds: Types.ObjectId[]): Promise<IResetCounts> => {
  const inOrgs = { organizationId: { $in: organizationIds } };
  const keys = seededKeys();

  const buyers = await find(Buyer, { ...inOrgs, name: startsWithQa, phoneE164: { $nin: keys.phones } });
  const campaigns = await find(Campaign, { ...inOrgs, name: startsWithQa, refCode: { $nin: keys.refCodes } });
  const estates = await find(Estate, { ...inOrgs, name: { ...startsWithQa, $nin: keys.estates } });
  const users = await find(User, { ...inOrgs, email: { $regex: WALKTHROUGH_RESET.emailPrefix, $nin: keys.emails } });
  const links = await find(TrackedLink, { ...inOrgs, campaignId: { $in: campaigns } });
  const inspections = await find(Inspection, { ...inOrgs, $or: [{ buyerId: { $in: buyers } }, { estateId: { $in: estates } }] });
  const removedIds = [...buyers, ...campaigns, ...estates, ...users, ...links, ...inspections];

  const counts: IResetCounts = {
    buyers: buyers.length,
    campaigns: campaigns.length,
    estates: estates.length,
    users: users.length,
    timelineEvents: await remove(TimelineEvent, { ...inOrgs, buyerId: { $in: buyers } }),
    buyerContacts: await remove(BuyerContact, { ...inOrgs, buyerId: { $in: buyers } }),
    attributions: await remove(BuyerAttribution, { ...inOrgs, $or: [{ buyerId: { $in: buyers } }, { campaignId: { $in: campaigns } }] }),
    inspections: await remove(Inspection, { _id: { $in: inspections } }),
    linkClicks: await remove(LinkClick, { ...inOrgs, campaignId: { $in: campaigns } }),
    trackedLinks: await remove(TrackedLink, { _id: { $in: links } }),
    units: await remove(Unit, { ...inOrgs, estateId: { $in: estates } }),
    paymentPlans: await remove(PaymentPlan, { ...inOrgs, estateId: { $in: estates } }),
    propertyInfoVersions: await remove(PropertyInfoVersion, { ...inOrgs, estateId: { $in: estates } }),
    invitations: await remove(Invitation, { ...inOrgs, email: { $regex: WALKTHROUGH_RESET.emailPrefix, $nin: keys.emails } }),
    supportGrants: await remove(SupportAccessGrant, { ...inOrgs, reason: startsWithQa }),
    sessions: await remove(Session, { principalId: { $in: users } }),
    auditEvents: await remove(AuditEvent, { ...inOrgs, entityId: { $in: removedIds } }),
  };
  await remove(Buyer, { _id: { $in: buyers } });
  await remove(Campaign, { _id: { $in: campaigns } });
  await remove(Estate, { _id: { $in: estates } });
  await remove(User, { _id: { $in: users } });
  return counts;
};
