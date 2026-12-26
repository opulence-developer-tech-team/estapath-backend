import { Types } from "mongoose";
import { BuyerLocationType, BuyerSource, BuyerStage, PreferredChannel } from "../../src/buyer/enum";
import { overdueOf, splitCovered } from "../../src/collections/overdue";
import { ContactKind } from "../../src/dailyList/enum";
import { DailyBuyer, IDailyContact, IDailyDebt, IDailyFacts } from "../../src/dailyList/interface";
import { reminderEligibility } from "../../src/reminder/eligibility";
import { IPendingMoney } from "../../src/reminder/interface";
import { MessagePurpose } from "../../src/timeline/enum";

// The data set of 15 §13.2, written by hand before the build. Lagos is
// UTC+1 all year. Each buyer's records are given as they stand at 08:00 on
// Monday 11, Tuesday 12 and Wednesday 13 January 2027.
export const ZONE = "Africa/Lagos";
const NAIRA = 100;
export const at = (day: number, time = "09:00", month = "01") => new Date(`2027-${month}-${String(day).padStart(2, "0")}T${time}:00+01:00`);
const dec = (day: number, time = "09:00") => new Date(`2026-12-${String(day).padStart(2, "0")}T${time}:00+01:00`);

export const id = (number: number) => new Types.ObjectId(number.toString(16).padStart(24, "0"));
export const ADA = id(0xa1);
export const BOLA = id(0xb1);
export const TOLA = id(0xc1);
const IMPORT = id(0xe1);
export const ESTATE = id(0xf1);

export interface IInstalmentFixture {
  due: string;
  amount: number;
  paid?: number;
}
export interface IBuyerFixture {
  number: number;
  name: string;
  buyer?: Partial<DailyBuyer>;
  inspection?: Date;
  instalments?: IInstalmentFixture[];
  pending?: number;
  contacts?: Omit<IDailyContact, "buyerId">[];
}

const oldContact = dec(28);
export const factsOf = (fixture: IBuyerFixture, now: Date): IDailyFacts => {
  const buyerId = id(fixture.number);
  const saleId = id(0x1000 + fixture.number);
  const hasSale = Boolean(fixture.instalments);
  const buyer: DailyBuyer = {
    _id: buyerId,
    name: fixture.name,
    phoneE164: "+2348035550100",
    stage: hasSale ? BuyerStage.PayingInstalments : BuyerStage.Contacted,
    source: BuyerSource.Referral,
    assignedUserId: ADA,
    lastContactAt: oldContact,
    enquiredAt: dec(1),
    preferredChannel: PreferredChannel.WhatsApp,
    optedOut: false,
    locationType: BuyerLocationType.InCountry,
    timezone: ZONE,
    countryCode: "NG",
    hasSale,
    paymentReminders: hasSale,
    ...fixture.buyer,
  };
  const debts: IDailyDebt[] = [];
  if (fixture.instalments) {
    const account = {
      saleId,
      isActive: true,
      isFullyPaid: false,
      instalments: fixture.instalments.map((row, index) => ({
        instalmentId: id(0x2000 + fixture.number * 16 + index),
        sequence: index + 1,
        dueDate: row.due,
        amountDueMinor: row.amount * NAIRA,
        paidMinor: (row.paid ?? 0) * NAIRA,
      })),
    };
    const pending: IPendingMoney[] = fixture.pending ? [{ amountMinor: fixture.pending * NAIRA, expectedInstalmentIds: [] }] : [];
    const today = new Date(now.getTime() + 3_600_000).toISOString().slice(0, 10);
    const row = overdueOf(account, today);
    const { uncovered } = splitCovered(row ? [row] : [], new Map([[String(saleId), (fixture.pending ?? 0) * NAIRA]]));
    for (const debt of uncovered) {
      debts.push({
        ...debt,
        sale: { _id: saleId, buyerId, unitId: id(0x3000 + fixture.number), estateId: ESTATE },
        oldestInstalmentId: account.instalments.find((item) => item.amountDueMinor > item.paidMinor)!.instalmentId,
        leftMinor: account.instalments.reduce((sum, item) => sum + item.amountDueMinor - item.paidMinor, 0),
        eligibility: reminderEligibility({ buyer, account, pending, now, timeZone: ZONE }),
      });
    }
  }
  return {
    buyer,
    inspections: fixture.inspection ? [{ _id: id(0x4000 + fixture.number), buyerId, estateId: ESTATE, unitId: undefined, scheduledAt: fixture.inspection }] : [],
    debts,
    contacts: (fixture.contacts ?? []).map((contact) => ({ ...contact, buyerId })),
  };
};

const next = (nextAction: string, nextActionAt: Date, nextActionSetAt = oldContact) => ({ nextAction, nextActionAt, nextActionSetAt });
const reminder = (when: Date, number: number) => ({ kind: ContactKind.Message, at: when, purpose: MessagePurpose.InstalmentOverdue, instalmentIds: [id(0x2000 + number * 16)] });

const HALIMA = { number: 4, name: "Halima Sani", buyer: { optedOut: true, optedOutAt: dec(12) }, inspection: at(12, "10:00") };
const MUSA = { number: 7, name: "Musa Idris", buyer: { stage: BuyerStage.Qualified, lastContactAt: at(2) } };
const RITA = { number: 13, name: "Rita Okon", buyer: { assignedUserId: undefined, importBatchId: IMPORT, source: BuyerSource.Import } };
const BLESSING = { number: 14, name: "Blessing Okoro", buyer: { assignedUserId: undefined, importBatchId: IMPORT, source: BuyerSource.Import, ...next("Ask about the plot", at(11)) } };
const KUNLE = { number: 15, name: "Kunle Dada", buyer: { assignedUserId: TOLA, ...next("Call him", at(10)) } };
const ZAINAB = { number: 16, name: "Zainab Bala", buyer: { assignedUserId: BOLA, ...next("Ask about the papers", at(25)) }, instalments: [{ due: "2027-01-11", amount: 600_000 }], pending: 600_000 };
const KEMI = { number: 9, name: "Kemi Lawal", buyer: { assignedUserId: BOLA, stage: BuyerStage.Negotiation, ...next("See if she still wants a plot", at(13)) } };
const IFE = {
  number: 8,
  name: "Ife Adeyemi",
  buyer: { assignedUserId: BOLA, paymentRemindersPausedUntil: at(13, "00:00"), pauseReason: "travelling" },
  instalments: [{ due: "2027-01-01", amount: 750_000 }],
};
const FUNKE = { number: 2, name: "Funke Bello", buyer: next("Ask about the inspection", at(12, "00:00")) };
const GRACE = { number: 6, name: "Grace Udo", buyer: { stage: BuyerStage.Enquiry, enquiredAt: at(10), lastContactAt: undefined, source: BuyerSource.Instagram } };
const PETER = { number: 12, name: "Peter Eze", buyer: { stage: BuyerStage.Enquiry, enquiredAt: at(11, "07:00"), lastContactAt: undefined, source: BuyerSource.Instagram } };
const SADE = { number: 10, name: "Sade Cole", buyer: { assignedUserId: BOLA } };
const decemberJanuary = (december = 0, january = 0) => [
  { due: "2026-12-02", amount: 400_000, paid: december },
  { due: "2027-01-02", amount: 400_000, paid: january },
];
const uche = (contacts: IBuyerFixture["contacts"] = [], lastContactAt = oldContact) => ({
  number: 17,
  name: "Uche Nnamdi",
  buyer: { ...next("Send the payment plan", at(20), at(4)), lastContactAt },
  instalments: [{ due: "2027-01-06", amount: 250_000 }],
  contacts,
});

export const MONDAY: IBuyerFixture[] = [
  { number: 1, name: "Chidi Okafor", buyer: next("Ask about the visit", at(8)), inspection: at(11, "14:00"), instalments: [{ due: "2027-01-05", amount: 500_000 }] },
  FUNKE,
  { number: 3, name: "Emeka Obi", buyer: { locationType: BuyerLocationType.Abroad, timezone: "Europe/London", ...next("Send the video", at(11, "10:00")) } },
  HALIMA,
  { number: 5, name: "Tunde Ajayi", instalments: [{ due: "2027-01-04", amount: 1_000_000 }], pending: 1_000_000 },
  GRACE,
  MUSA,
  IFE,
  KEMI,
  { ...SADE, instalments: decemberJanuary(), pending: 500_000 },
  { number: 11, name: "Yakubu Garba", buyer: { assignedUserId: BOLA, stage: BuyerStage.InspectionScheduled }, inspection: at(10, "16:00") },
  { ...PETER, buyer: { ...PETER.buyer, assignedUserId: undefined } },
  RITA,
  BLESSING,
  KUNLE,
  ZAINAB,
  uche(),
];

// Chidi's visit is completed and his follow-up is on the 14th; Emeka moved;
// Yakubu a no-show with no follow-up; Tunde's payment rejected; Peter given to Bola.
const CHIDI_AFTER = {
  number: 1,
  name: "Chidi Okafor",
  buyer: { ...next("Check if the payment came in", at(14), at(11)), lastContactAt: at(11) },
  instalments: [{ due: "2027-01-05", amount: 500_000 }],
  contacts: [reminder(at(11), 1)],
};
const EMEKA_AFTER = { number: 3, name: "Emeka Obi", buyer: { locationType: BuyerLocationType.Abroad, timezone: "Europe/London", ...next("Send the video", at(13, "10:00"), at(11)) } };
const YAKUBU_AFTER = { number: 11, name: "Yakubu Garba", buyer: { assignedUserId: BOLA, stage: BuyerStage.InspectionScheduled } };
const TUNDE_AFTER = { number: 5, name: "Tunde Ajayi", instalments: [{ due: "2027-01-04", amount: 1_000_000 }] };
const PETER_AFTER = { ...PETER, buyer: { ...PETER.buyer, assignedUserId: BOLA } };
const UCHE_AFTER = uche([reminder(at(11, "09:15"), 17)], at(11, "09:15"));

export const TUESDAY: IBuyerFixture[] = [
  CHIDI_AFTER,
  FUNKE,
  EMEKA_AFTER,
  HALIMA,
  TUNDE_AFTER,
  { ...GRACE, contacts: [{ kind: ContactKind.MissedCall, at: at(11, "11:00") }] },
  MUSA,
  IFE,
  KEMI,
  { ...SADE, instalments: decemberJanuary(), pending: 500_000 },
  YAKUBU_AFTER,
  PETER_AFTER,
  RITA,
  BLESSING,
  KUNLE,
  ZAINAB,
  UCHE_AFTER,
];

export const WEDNESDAY: IBuyerFixture[] = [
  CHIDI_AFTER,
  FUNKE,
  EMEKA_AFTER,
  HALIMA,
  TUNDE_AFTER,
  {
    ...GRACE,
    buyer: { ...GRACE.buyer, lastContactAt: at(12, "10:00"), ...next("Check if she replied", at(16), at(12)) },
    contacts: [{ kind: ContactKind.MissedCall, at: at(11, "11:00") }, { kind: ContactKind.AnsweredCall, at: at(12, "10:00") }],
  },
  MUSA,
  IFE,
  KEMI,
  { ...SADE, instalments: decemberJanuary(400_000, 100_000) },
  YAKUBU_AFTER,
  PETER_AFTER,
  RITA,
  BLESSING,
  KUNLE,
  ZAINAB,
  UCHE_AFTER,
];
