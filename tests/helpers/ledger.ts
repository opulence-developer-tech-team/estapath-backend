import { Types } from "mongoose";
import { vi } from "vitest";
import { asOrganization } from "./context";
import { Organization } from "../../src/organization/entity";
import { OrganizationCreatedVia } from "../../src/organization/enum";
import { Estate } from "../../src/estate/entity";
import { Unit } from "../../src/unit/entity";
import { UnitType } from "../../src/unit/enum";
import { Buyer } from "../../src/buyer/entity";
import { BuyerLocationType, BuyerSource, BuyerStage } from "../../src/buyer/enum";
import { Permission, Role } from "../../src/user/enum";
import { ILedgerActor, ITermsInput } from "../../src/ledger/interface";
import { DepositType, InstalmentAmountRule, PlanFrequency } from "../../src/paymentPlan/enum";
import { SaleAccount } from "../../src/saleAccount/entity";
import { PaymentState } from "../../src/paymentState/entity";
import { LedgerEntry } from "../../src/ledgerEntry/entity";
import { PaymentEvent } from "../../src/paymentEvent/entity";
import { Payment } from "../../src/payment/entity";
import { PaymentParty } from "../../src/paymentParty/entity";
import { Sale } from "../../src/sale/entity";
import { ScheduleVersion } from "../../src/scheduleVersion/entity";
import { Instalment } from "../../src/instalment/entity";

// Naira in kobo: the database stores minor units (04 §4 shows naira for
// reading and kobo in the JSON).
export const naira = (amount: number) => amount * 100;

// A calendar date as the API receives a payment date: midnight UTC.
export const day = (date: string) => new Date(`${date}T00:00:00.000Z`);

// Runs the next operations at this exact instant (createdAt of everything
// they write). Only Date is faked; timers run normally.
export const at = (iso: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
};

export const realTime = () => vi.useRealTimers();

// Custom terms: a fixed deposit and equal monthly instalments.
export const equalTerms = (depositMinor: number, instalmentCount: number, name = "Custom terms"): ITermsInput => ({
  name,
  depositType: DepositType.Fixed,
  depositMinor,
  instalmentCount,
  instalmentAmountRule: InstalmentAmountRule.EqualSplit,
  frequency: PlanFrequency.Monthly,
});

export interface ILedgerWorld {
  organizationId: Types.ObjectId;
  owner: ILedgerActor;
  admin: ILedgerActor;
  rep: ILedgerActor;
  inOrg: <T>(fn: () => PromiseLike<T>) => Promise<T>;
  estateId: Types.ObjectId;
  newUnit: (label: string, priceMinor: number) => Promise<Types.ObjectId>;
  newBuyer: (name: string, assignedUserId?: Types.ObjectId) => Promise<Types.ObjectId>;
}

// One Nigerian organisation (NGN, Africa/Lagos) with two Owner/Admins, a
// sales rep who may record payments, and an active estate.
export const createLedgerWorld = async (settings: { requireDifferentVerifier?: boolean } = {}): Promise<ILedgerWorld> => {
  const organization = await Organization.create({
    name: `Ledger Org ${new Types.ObjectId().toString().slice(-6)}`,
    country: "NG",
    currency: "NGN",
    timezone: "Africa/Lagos",
    locale: "en-NG",
    createdVia: OrganizationCreatedVia.Seed,
    settings: { requireDifferentVerifier: settings.requireDifferentVerifier ?? false },
  });
  const organizationId = organization._id;
  const owner: ILedgerActor = { _id: new Types.ObjectId(), role: Role.OwnerAdmin, permissions: [] };
  const admin: ILedgerActor = { _id: new Types.ObjectId(), role: Role.OwnerAdmin, permissions: [] };
  const rep: ILedgerActor = { _id: new Types.ObjectId(), role: Role.SalesRep, permissions: [Permission.RecordPayments] };
  const inOrg = <T>(fn: () => PromiseLike<T>) => asOrganization(organizationId, fn);
  const estate = await inOrg(() => Estate.create({ name: "Palm Grove", createdBy: owner._id }));

  return {
    organizationId,
    owner,
    admin,
    rep,
    inOrg,
    estateId: estate._id,
    newUnit: async (label, priceMinor) =>
      (
        await inOrg(() =>
          Unit.create({ estateId: estate._id, label, type: UnitType.Plot, size: { value: 450, unit: "sqm" }, priceMinor, currency: "NGN", createdBy: owner._id })
        )
      )._id,
    newBuyer: async (name, assignedUserId) =>
      (
        await inOrg(() =>
          Buyer.create({
            name,
            nameLower: name.toLowerCase(),
            source: BuyerSource.Other,
            locationType: BuyerLocationType.InCountry,
            countryCode: "NG",
            timezone: "Africa/Lagos",
            currency: "NGN",
            stage: BuyerStage.Negotiation,
            stageChangedAt: new Date(),
            enquiredAt: new Date(),
            assignedUserId,
            createdBy: owner._id,
          })
        )
      )._id,
  };
};

// Every financial record in the organisation, counted: a failed operation
// must leave these exactly as they were.
export const moneyCounts = async (world: ILedgerWorld) =>
  world.inOrg(async () => ({
    sales: await Sale.countDocuments().setOptions({ withDeleted: true }),
    scheduleVersions: await ScheduleVersion.countDocuments(),
    instalments: await Instalment.countDocuments(),
    saleAccounts: await SaleAccount.countDocuments(),
    payments: await Payment.countDocuments(),
    paymentParties: await PaymentParty.countDocuments(),
    paymentEvents: await PaymentEvent.countDocuments(),
    paymentStates: await PaymentState.countDocuments(),
    ledgerEntries: await LedgerEntry.countDocuments(),
    saleAccountVersions: (await SaleAccount.find().lean()).map((row) => `${row.saleId}:${row.version}`).sort(),
    paymentSequences: (await PaymentState.find().lean()).map((row) => `${row.paymentId}:${row.lastSequence}`).sort(),
  }));
