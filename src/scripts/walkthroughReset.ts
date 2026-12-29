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
import { AiSuggestion } from "../aiSuggestion/entity";
import { Buyer } from "../buyer/entity";
import { BuyerRemoval } from "../buyerRemoval/entity";
import { BuyerContact } from "../buyerContact/entity";
import { TimelineEvent } from "../timeline/entity";
import { Campaign } from "../campaign/entity";
import { LinkClick, TrackedLink } from "../trackedLink/entity";
import { BuyerAttribution } from "../buyerAttribution/entity";
import { Inspection } from "../inspection/entity";
import { InspectionDay } from "../inspectionDay/entity";
import { Sale } from "../sale/entity";
import { SaleAccount } from "../saleAccount/entity";
import { ScheduleVersion } from "../scheduleVersion/entity";
import { Instalment } from "../instalment/entity";
import { Payment } from "../payment/entity";
import { PaymentEvent } from "../paymentEvent/entity";
import { PaymentState } from "../paymentState/entity";
import { PaymentParty } from "../paymentParty/entity";
import { LedgerEntry } from "../ledgerEntry/entity";
import { StoredFile } from "../storedFile/entity";
import { IssuedReceipt, IssuedReceiptParty } from "../issuedReceipt/entity";
import { EstatePhoto } from "../estatePhoto/entity";
import { EstatePageVisit, EstateShare } from "../estatePage/entity";
import { StoredFilePurpose } from "../storedFile/enum";
import { storageUtil } from "../utils/storage";
import { UnitStatus } from "../unit/enum";
import { ledgerService } from "../ledger/service";
import { requestContext } from "../utils/requestContext";
import { MetricBaseline } from "../metricBaseline/entity";
import { ImportBatch } from "../importBatch/entity";
import { ChatImport } from "../chatImport/entity";
import { ImportRow } from "../importRow/entity";
import { SEED_ORGANIZATIONS } from "./seedData";
import { SEED_ESTATES } from "./seedEstates";
import { SEED_BUYERS, SEED_CAMPAIGNS } from "./seedPipeline.data";
import { SEED_MONEY_CASES } from "./seedSales.data";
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

// Why the reset may not connect, or null when it may: only as its own user
// (WALKTHROUGH_RESET_MONGODB_URI), never as the app user, no fallback.
export const resetConnectionRefusal = (resetUri: string, appUri: string) => {
  if (!resetUri) return "Refused: WALKTHROUGH_RESET_MONGODB_URI is not set. The reset connects only as its own database user (estapath, RUNBOOK.md §8a), never with MONGODB_URI. Add it to .env and run again.";
  if (resetUri === appUri) return "Refused: WALKTHROUGH_RESET_MONGODB_URI is the same as MONGODB_URI. The reset needs its own database user (estapath, RUNBOOK.md §8a).";
  return null;
};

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
  phones: [...SEED_BUYERS, ...SEED_MONEY_CASES.flatMap((seed) => (seed.buyer ? [seed.buyer] : []))].map((buyer) => phoneUtil.toE164(buyer.phone, "NG")).filter((phone): phone is string => Boolean(phone)),
});

const find = async (model: { collection: Collection }, filter: Record<string, unknown>) =>
  ids((await native(model).find(filter, { projection: { _id: 1 } }).toArray()) as { _id: Types.ObjectId }[]);

const remove = async (model: { collection: Collection }, filter: Record<string, unknown>) => (await native(model).deleteMany(filter)).deletedCount;

const distinctIds = async (model: { collection: Collection }, key: string, filter: Record<string, unknown>) =>
  (await native(model).distinct(key, filter)) as Types.ObjectId[];

/**
 * Phase 4: the walkthrough's sales and payments. A QA sale is one for a QA
 * buyer or on a QA estate's unit. A QA payment was ever matched to a QA
 * buyer or sale, was recorded by a QA person, or names a "QA …" sender or
 * reference; the seed's payments (references "SEED-…") never are. With them
 * go their ledger lines, events, schedules and caches; a unit they sold is
 * available again, and any other sale or payment whose ledger lost a line
 * has its cache rebuilt from what is left. Receipts go too (record and
 * bytes), unless a payment that stays carries them.
 */
const removeWalkthroughMoney = async (
  inOrgs: Record<string, unknown>,
  buyers: Types.ObjectId[],
  estates: Types.ObjectId[],
  users: Types.ObjectId[]
) => {
  const sales = await find(Sale, { ...inOrgs, $or: [{ buyerId: { $in: buyers } }, { estateId: { $in: estates } }] });
  const touched = await distinctIds(PaymentEvent, "paymentId", { ...inOrgs, $or: [{ buyerId: { $in: buyers } }, { saleId: { $in: sales } }] });
  const qaSenders = await distinctIds(PaymentParty, "paymentId", { ...inOrgs, senderName: startsWithQa });
  const payments = await find(Payment, {
    ...inOrgs,
    reference: { $not: new RegExp(WALKTHROUGH_RESET.seedPaymentReference) },
    $or: [
      { _id: { $in: [...touched, ...qaSenders] } },
      { initialBuyerId: { $in: buyers } },
      { initialSaleId: { $in: sales } },
      { createdBy: { $in: users } },
      { reference: startsWithQa },
    ],
  });

  // Caches outside the removed set that lose ledger lines: rebuilt after.
  const lost = { $or: [{ paymentId: { $in: payments } }, { saleId: { $in: sales } }] };
  const survivingSales = await distinctIds(LedgerEntry, "saleId", { ...inOrgs, ...lost, saleId: { $nin: sales, $ne: null } });
  const survivingPayments = await distinctIds(LedgerEntry, "paymentId", { ...inOrgs, ...lost, paymentId: { $nin: payments } });
  const soldUnits = { ...inOrgs, currentSaleId: { $in: sales } };
  const keptReceipts = await distinctIds(Payment, "receiptFileId", { ...inOrgs, _id: { $nin: payments }, receiptFileId: { $ne: null } });
  const receipts = (await native(StoredFile)
    .find({ ...inOrgs, purpose: StoredFilePurpose.Receipt, _id: { $nin: keptReceipts } }, { projection: { _id: 1, storageKey: 1 } })
    .toArray()) as { _id: Types.ObjectId; storageKey: string }[];

  // Phase 7b: the receipts made for buyers from these payments.
  const issued = await find(IssuedReceipt, { ...inOrgs, $or: [{ paymentId: { $in: payments } }, { buyerId: { $in: buyers } }] });

  const counts = {
    issuedReceipts: await remove(IssuedReceipt, { _id: { $in: issued } }),
    issuedReceiptParties: await remove(IssuedReceiptParty, { ...inOrgs, receiptId: { $in: issued } }),
    sales: sales.length,
    payments: payments.length,
    ledgerEntries: await remove(LedgerEntry, { ...inOrgs, ...lost }),
    paymentEvents: await remove(PaymentEvent, { ...inOrgs, paymentId: { $in: payments } }),
    paymentStates: await remove(PaymentState, { ...inOrgs, paymentId: { $in: payments } }),
    paymentParties: await remove(PaymentParty, { ...inOrgs, paymentId: { $in: payments } }),
    saleAccounts: await remove(SaleAccount, { ...inOrgs, saleId: { $in: sales } }),
    scheduleVersions: await remove(ScheduleVersion, { ...inOrgs, saleId: { $in: sales } }),
    instalments: await remove(Instalment, { ...inOrgs, saleId: { $in: sales } }),
    unitsReleased: (await native(Unit).updateMany(soldUnits, { $set: { status: UnitStatus.Available, statusChangedAt: new Date() }, $unset: { currentSaleId: "" } })).modifiedCount,
  };
  await remove(Payment, { _id: { $in: payments } });
  await remove(Sale, { _id: { $in: sales } });
  for (const receipt of receipts) await storageUtil.remove(receipt.storageKey);
  const storedFiles = await remove(StoredFile, { _id: { $in: ids(receipts) } });

  for (const saleId of survivingSales) {
    const sale = (await native(Sale).findOne({ _id: saleId }, { projection: { organizationId: 1 } })) as { organizationId: Types.ObjectId } | null;
    if (sale) await requestContext.runInOrganization(sale.organizationId, () => ledgerService.rebuildSaleAccount(saleId));
  }
  for (const paymentId of survivingPayments) {
    const payment = (await native(Payment).findOne({ _id: paymentId }, { projection: { organizationId: 1 } })) as { organizationId: Types.ObjectId } | null;
    if (payment) await requestContext.runInOrganization(payment.organizationId, () => ledgerService.rebuildPaymentState(paymentId));
  }
  return { counts: { ...counts, storedFiles }, removedIds: [...sales, ...payments, ...issued] };
};

// Removes the walkthrough records of these organisations; returns what went.
export const removeWalkthroughRecords = async (organizationIds: Types.ObjectId[]): Promise<IResetCounts> => {
  const inOrgs = { organizationId: { $in: organizationIds } };
  const keys = seededKeys();

  // Phase 7b: what a walkthrough put at the top of a demo company's receipts.
  // The logo's file stays: an old receipt may still show it (17 §A4).
  await native(Organization).updateMany({ _id: { $in: organizationIds } }, { $unset: { "settings.address": "", "settings.registrationNumber": "", "settings.logoFileId": "" } });

  const campaigns = await find(Campaign, { ...inOrgs, name: startsWithQa, refCode: { $nin: keys.refCodes } });
  const estates = await find(Estate, { ...inOrgs, name: { ...startsWithQa, $nin: keys.estates } });
  // 5b: imports into a QA estate. The buyers they made are named as in the
  // file, not "QA …": they go by the batch, with its rows and uploaded files.
  const importBatches = (await native(ImportBatch)
    .find({ ...inOrgs, estateId: { $in: estates } }, { projection: { _id: 1, files: 1 } })
    .toArray()) as { _id: Types.ObjectId; files: { fileId: Types.ObjectId }[] }[];
  const batchIds = ids(importBatches);
  // 18 §E: a removed buyer has no name or phone left to go by. Walkthroughs
  // remove only their own, and one with seeded money is the seed's.
  const seedPayments = await find(Payment, { ...inOrgs, reference: { $regex: WALKTHROUGH_RESET.seedPaymentReference } });
  const seedPayers = [
    ...(await distinctIds(Payment, "initialBuyerId", { _id: { $in: seedPayments } })),
    ...(await distinctIds(PaymentEvent, "buyerId", { ...inOrgs, paymentId: { $in: seedPayments } })),
  ];
  const buyers = await find(Buyer, {
    ...inOrgs,
    phoneE164: { $nin: keys.phones },
    $or: [{ name: startsWithQa }, { importBatchId: { $in: batchIds } }, { removedAt: { $exists: true }, _id: { $nin: seedPayers } }],
  });
  const importFiles = (await native(StoredFile)
    .find({ ...inOrgs, _id: { $in: importBatches.flatMap((batch) => batch.files.map((file) => file.fileId)) } }, { projection: { _id: 1, storageKey: 1 } })
    .toArray()) as { _id: Types.ObjectId; storageKey: string }[];
  const users = await find(User, { ...inOrgs, email: { $regex: WALKTHROUGH_RESET.emailPrefix, $nin: keys.emails } });
  const links = await find(TrackedLink, { ...inOrgs, campaignId: { $in: campaigns } });
  const inspections = await find(Inspection, { ...inOrgs, $or: [{ buyerId: { $in: buyers } }, { estateId: { $in: estates } }] });
  // Phase 7b: a group day of a QA estate, or one whose meeting point is a
  // walkthrough's ("QA …").
  const groupDays = await find(InspectionDay, { ...inOrgs, $or: [{ estateId: { $in: estates } }, { meetingPoint: startsWithQa }] });
  // 5d: a QA buyer's chat imports, their stored chats and the buyer's
  // Estapath AI suggestions. Imported messages go with the timeline.
  const chatImports = (await native(ChatImport)
    .find({ ...inOrgs, buyerId: { $in: buyers } }, { projection: { _id: 1, storedFileId: 1 } })
    .toArray()) as { _id: Types.ObjectId; storedFileId: Types.ObjectId }[];
  const chatFiles = (await native(StoredFile)
    .find({ ...inOrgs, _id: { $in: chatImports.map((row) => row.storedFileId) } }, { projection: { _id: 1, storageKey: 1, purgedAt: 1 } })
    .toArray()) as { _id: Types.ObjectId; storageKey: string; purgedAt?: Date }[];
  // An inspection's Fill in with AI draft has the inspection as its subject.
  const suggestions = await find(AiSuggestion, { ...inOrgs, subjectId: { $in: [...estates, ...buyers, ...inspections] } });
  // 10 December: a QA estate's photos (records and every size's file), and
  // the shares and page visits of QA estates or made by QA people.
  const photos = (await native(EstatePhoto)
    .find({ ...inOrgs, estateId: { $in: estates } }, { projection: { _id: 1, variants: 1 } })
    .toArray()) as { _id: Types.ObjectId; variants: { storageKey: string }[] }[];
  const shares = await find(EstateShare, { ...inOrgs, $or: [{ estateIds: { $in: estates } }, { sharedBy: { $in: users } }] });
  const money = await removeWalkthroughMoney(inOrgs, buyers, estates, users);
  const removedIds = [...buyers, ...campaigns, ...estates, ...users, ...links, ...inspections, ...groupDays, ...suggestions, ...ids(photos), ...money.removedIds, ...batchIds, ...ids(chatImports)];
  for (const file of importFiles) await storageUtil.remove(file.storageKey);
  for (const file of chatFiles) if (!file.purgedAt) await storageUtil.remove(file.storageKey);
  for (const photo of photos) for (const variant of photo.variants) await storageUtil.remove(variant.storageKey);

  // Phase 7: figures typed for a QA person's earlier months, and a month left
  // with no figure in it. A company's own typed figures stay.
  const baselines = await find(MetricBaseline, { ...inOrgs, $or: [{ userId: { $in: users } }, { metrics: {} }] });

  const counts: IResetCounts = {
    buyers: buyers.length,
    campaigns: campaigns.length,
    estates: estates.length,
    users: users.length,
    timelineEvents: await remove(TimelineEvent, { ...inOrgs, buyerId: { $in: buyers } }),
    buyerContacts: await remove(BuyerContact, { ...inOrgs, buyerId: { $in: buyers } }),
    attributions: await remove(BuyerAttribution, { ...inOrgs, $or: [{ buyerId: { $in: buyers } }, { campaignId: { $in: campaigns } }] }),
    inspections: await remove(Inspection, { _id: { $in: inspections } }),
    inspectionDays: await remove(InspectionDay, { _id: { $in: groupDays } }),
    linkClicks: await remove(LinkClick, { ...inOrgs, campaignId: { $in: campaigns } }),
    trackedLinks: await remove(TrackedLink, { _id: { $in: links } }),
    units: await remove(Unit, { ...inOrgs, estateId: { $in: estates } }),
    paymentPlans: await remove(PaymentPlan, { ...inOrgs, estateId: { $in: estates } }),
    propertyInfoVersions: await remove(PropertyInfoVersion, { ...inOrgs, estateId: { $in: estates } }),
    // Phase 5a: a QA estate's Estapath AI suggestions. Its AI runs stay:
    // airuns is append-only (the month's spend), and they expire on their own.
    aiSuggestions: await remove(AiSuggestion, { _id: { $in: suggestions } }),
    estatePhotos: await remove(EstatePhoto, { _id: { $in: ids(photos) } }),
    estatePageVisits: await remove(EstatePageVisit, {
      ...inOrgs,
      $or: [{ estateId: { $in: estates } }, { shareId: { $in: shares } }, { campaignId: { $in: campaigns } }, { sharedBy: { $in: users } }],
    }),
    estateShares: await remove(EstateShare, { _id: { $in: shares } }),
    invitations: await remove(Invitation, { ...inOrgs, email: { $regex: WALKTHROUGH_RESET.emailPrefix, $nin: keys.emails } }),
    supportGrants: await remove(SupportAccessGrant, { ...inOrgs, reason: startsWithQa }),
    sessions: await remove(Session, { principalId: { $in: users } }),
    auditEvents: await remove(AuditEvent, { ...inOrgs, entityId: { $in: [...removedIds, ...baselines] } }),
    ...money.counts,
    importBatches: await remove(ImportBatch, { _id: { $in: batchIds } }),
    importRows: await remove(ImportRow, { ...inOrgs, batchId: { $in: batchIds } }),
    buyerRemovals: await remove(BuyerRemoval, { ...inOrgs, buyerId: { $in: buyers } }),
    chatImports: await remove(ChatImport, { _id: { $in: ids(chatImports) } }),
    metricBaselines: await remove(MetricBaseline, { _id: { $in: baselines } }),
  };
  counts.storedFiles += await remove(StoredFile, { _id: { $in: [...ids(importFiles), ...ids(chatFiles)] } });
  await remove(Buyer, { _id: { $in: buyers } });
  await remove(Campaign, { _id: { $in: campaigns } });
  await remove(Estate, { _id: { $in: estates } });
  await remove(User, { _id: { $in: users } });
  return counts;
};
