import { Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { Inspection } from "../inspection/entity";
import { InspectionStatus } from "../inspection/enum";
import { Sale } from "../sale/entity";
import { ISale } from "../sale/interface";
import { SaleAccount } from "../saleAccount/entity";
import { ISaleAccount } from "../saleAccount/interface";
import { PaymentState } from "../paymentState/entity";
import { IPaymentState } from "../paymentState/interface";
import { VerificationStatus } from "../paymentState/enum";
import { Unit } from "../unit/entity";
import { Estate } from "../estate/entity";
import { TimelineEvent } from "../timeline/entity";
import { CallOutcome, MessagePurpose, TimelineKind } from "../timeline/enum";
import { ICallLog } from "../timeline/interface";
import { IOrganization } from "../organization/interface";
import { IUser } from "../user/interface";
import { Role, UserStatus } from "../user/enum";
import { userService } from "../user/service";
import { overdueOf, splitCovered, IOverdueRow } from "../collections/overdue";
import { reminderEligibility } from "../reminder/eligibility";
import { AppError } from "../utils/error";
import { zonedTime } from "../utils/zonedTime";
import { DAILY_LIMITS } from "./constants";
import { ContactKind, DailyAction, DailyReason, DailySection } from "./enum";
import { DailyBuyer, DailyInspection, IDailyContact, IDailyDebt, IDailyFacts, IDailyListQuery, IDailyPerson, IDailyRow, IOpenBuyer, IPublicDailyList, IPublicDailyRow, IPublicOpenRow } from "./interface";
import { buildDailyList, dailyCursor } from "./rules";
import { happenedLine, ILineContext, labelFor, lineFor, noteFor } from "./lines";
import { briefFor, lastReached } from "./brief";
import { followUpFor, REASON_PURPOSE } from "./followUp";
import { buyerService } from "../buyer/service";
import { contactGate } from "../buyer/contactGate";
import { BuyerLocationType } from "../buyer/enum";

const BUYER_FIELDS =
  "name phoneE164 stage source assignedUserId nextAction nextActionAt nextActionSetAt nextActionMoves lastContactAt enquiredAt preferredChannel optedOut optedOutAt locationType timezone hasSale paymentReminders paymentRemindersPausedUntil pauseReason importBatchId";
const OPEN_FIELDS = `${BUYER_FIELDS} budgetMinMinor budgetMaxMinor interests aiSummary`;

const DAY_MS = 86_400_000;

type SaleRow = Pick<ISale, "_id" | "buyerId" | "unitId" | "estateId">;

const group = <T>(rows: T[], keyOf: (row: T) => string) => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  return groups;
};
const unique = (ids: (Types.ObjectId | undefined)[]) => [...new Set(ids.filter(Boolean).map(String))].map((id) => new Types.ObjectId(id));

/**
 * The daily action list (15). Every query runs in the request's organisation
 * (tenant plugin), and none grows with the number of rows: each is one
 * read for all the buyers together.
 */
class DailyListService {
  // Whose list: the caller's own, or a person an Owner/Admin picked.
  private async person(user: IUser, repId?: string) {
    if (!repId || repId === String(user._id)) return null;
    if (user.role !== Role.OwnerAdmin) throw new AppError(403, "Only an Owner/Admin can open someone else's list.");
    const person = await userService.findById(repId);
    if (!person) throw new AppError(404, "Team member not found.");
    return person;
  }

  // Overdue sales that pending money doesn't cover, by buyer.
  private async debts(buyers: DailyBuyer[], now: Date, timeZone: string) {
    const withSale = buyers.filter((buyer) => buyer.hasSale);
    if (!withSale.length) return new Map<string, IDailyDebt[]>();
    const today = zonedTime.calendarDate(now, timeZone);
    const sales = await Sale.find({ buyerId: { $in: withSale.map((buyer) => buyer._id) }, isActive: true }).select("buyerId unitId estateId").lean<SaleRow[]>();
    if (!sales.length) return new Map<string, IDailyDebt[]>();
    const accounts = await SaleAccount.find({ saleId: { $in: sales.map((sale) => sale._id) }, isActive: true, isFullyPaid: false })
      .select("saleId instalments isActive isFullyPaid")
      .lean<ISaleAccount[]>();
    const accountBySale = new Map(accounts.map((account) => [String(account.saleId), account]));
    const overdue = accounts.map((account) => overdueOf(account, today)).filter((row): row is IOverdueRow => row !== null);
    if (!overdue.length) return new Map<string, IDailyDebt[]>();

    const pending = await PaymentState.find({ currentSaleId: { $in: overdue.map((row) => row.saleId) }, verificationStatus: VerificationStatus.PendingVerification })
      .select("currentSaleId amountMinor expectedInstalmentIds")
      .lean<IPaymentState[]>();
    const pendingBySale = group(pending, (row) => String(row.currentSaleId));
    const { uncovered } = splitCovered(overdue, new Map([...pendingBySale].map(([id, rows]) => [id, rows.reduce((sum, row) => sum + row.amountMinor, 0)])));

    const saleById = new Map(sales.map((sale) => [String(sale._id), sale]));
    const buyerById = new Map(withSale.map((buyer) => [String(buyer._id), buyer]));
    const debts = uncovered.map((row): IDailyDebt => {
      const sale = saleById.get(String(row.saleId))!;
      const account = accountBySale.get(String(row.saleId))!;
      const owed = account.instalments.filter((item) => item.amountDueMinor > item.paidMinor);
      const oldest = [...owed].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.sequence - b.sequence)[0];
      return {
        ...row,
        sale,
        oldestInstalmentId: oldest.instalmentId,
        leftMinor: owed.reduce((sum, item) => sum + item.amountDueMinor - item.paidMinor, 0),
        eligibility: reminderEligibility({ buyer: buyerById.get(String(sale.buyerId))!, account, pending: pendingBySale.get(String(row.saleId)) ?? [], now, timeZone }),
      };
    });
    return group(debts, (debt) => String(debt.sale.buyerId));
  }

  // The calls logged with these buyers, newest needed only: 90 days.
  private async contacts(buyerIds: Types.ObjectId[], now: Date) {
    if (!buyerIds.length) return new Map<string, IDailyContact[]>();
    const rows = await TimelineEvent.find({ buyerId: { $in: buyerIds }, kind: { $in: [TimelineKind.Call] }, occurredAt: { $gte: new Date(now.getTime() - DAILY_LIMITS.contactDays * DAY_MS) } })
      .select("kind buyerId occurredAt outcome purpose actorUserId")
      .lean<ICallLog[]>();
    return group(
      rows.map((row): IDailyContact => ({
        buyerId: row.buyerId,
        kind: row.outcome === CallOutcome.Answered ? ContactKind.AnsweredCall : ContactKind.MissedCall,
        at: row.occurredAt,
        byUserId: row.actorUserId,
        purpose: row.purpose,
      })),
      (row) => String(row.buyerId)
    );
  }

  // Plot labels and estate names for the rows shown, in two reads.
  private async places(rows: IDailyRow[], more: { inspections: DailyInspection[]; estateIds: Types.ObjectId[] } = { inspections: [], estateIds: [] }) {
    const inspections = [...more.inspections, ...rows.flatMap((row) => row.reasons.map(({ inspection }) => inspection)).filter((inspection): inspection is DailyInspection => Boolean(inspection))];
    const unitIds = unique([...inspections.map((inspection) => inspection.unitId), ...rows.flatMap((row) => row.debts.map((debt) => debt.sale.unitId))]);
    const estateIds = unique([...inspections.map((inspection) => inspection.estateId), ...more.estateIds]);
    const [units, estates] = await Promise.all([
      unitIds.length ? Unit.find({ _id: { $in: unitIds } }).setOptions({ withDeleted: true }).select("label").lean() : [],
      estateIds.length ? Estate.find({ _id: { $in: estateIds } }).setOptions({ withDeleted: true }).select("name").lean() : [],
    ]);
    return { units: new Map(units.map((unit) => [String(unit._id), unit.label])), estates: new Map(estates.map((estate) => [String(estate._id), estate.name])) };
  }

  private toPublic(row: IDailyRow, context: ILineContext, organization: IOrganization): IPublicDailyRow {
    const { buyer, reasons } = row;
    const [first, ...others] = reasons;
    const inspection = first.inspection;
    return {
      buyer: { id: String(buyer._id), name: buyer.name, stage: buyer.stage },
      reason: first.reason,
      line: lineFor(row, first, context),
      labels: others.map((reason) => ({ reason: reason.reason, text: labelFor(row, reason, context) })),
      note: noteFor(row, context),
      action: row.action,
      noRep: !buyer.assignedUserId,
      ...(buyer.optedOut && { optedOut: { at: buyer.optedOutAt } }),
      ...(buyer.locationType === BuyerLocationType.Abroad && buyer.timezone !== organization.timezone && { timezone: buyer.timezone }),
      ...((buyer.nextActionMoves ?? 0) >= DAILY_LIMITS.movesShown && { movedTimes: buyer.nextActionMoves }),
      ...(inspection && { inspectionId: String(inspection._id) }),
      ...(first.reason === DailyReason.InstalmentOverdue && { saleId: String(row.debts[0].saleId) }),
    };
  }

  public async list(user: IUser, organization: IOrganization, query: IDailyListQuery, now = new Date()): Promise<IPublicDailyList> {
    const { timezone: timeZone, currency, locale } = organization;
    const person = await this.person(user, query.repId);
    const isOwner = user.role === Role.OwnerAdmin;
    const listUserId = person?._id ?? user._id;
    // An Owner's own list also holds the buyers nobody has (15 §3.1).
    const ownList = isOwner && !person;
    const buyers = await Buyer.find({ assignedUserId: ownList ? { $in: [listUserId, null] } : listUserId })
      .select(BUYER_FIELDS)
      .lean<DailyBuyer[]>();
    const buyerIds = buyers.map((buyer) => buyer._id);

    const [inspections, debts, team, assigned] = await Promise.all([
      buyerIds.length
        ? Inspection.find({ buyerId: { $in: buyerIds }, status: InspectionStatus.Scheduled }).select("buyerId estateId unitId scheduledAt").lean<DailyInspection[]>()
        : Promise.resolve([] as DailyInspection[]),
      this.debts(buyers, now, timeZone),
      isOwner ? userService.listTeam() : Promise.resolve([]),
      isOwner ? Buyer.aggregate<{ _id: Types.ObjectId | null; count: number }>([{ $match: {} }, { $group: { _id: "$assignedUserId", count: { $sum: 1 } } }]) : Promise.resolve([]),
    ]);
    const inspectionsByBuyer = group(inspections, (inspection) => String(inspection.buyerId));
    const factsOf = (contacts: Map<string, IDailyContact[]>, list = buyers): IDailyFacts[] =>
      list.map((buyer) => {
        const id = String(buyer._id);
        return { buyer, inspections: inspectionsByBuyer.get(id) ?? [], debts: debts.get(id) ?? [], contacts: contacts.get(id) ?? [] };
      });

    // First without calls and messages, to learn whose to read: only the
    // buyers with a reason, never everybody's.
    const before = buildDailyList(factsOf(new Map()), now, timeZone);
    const contacts = await this.contacts([...before.rows, ...before.laterToday].map((row) => row.buyer._id), now);
    const { rows, laterToday, noNextStep } = buildDailyList(factsOf(contacts), now, timeZone);

    const remaining = dailyCursor.after(rows, query.after);
    const page = remaining.slice(0, DAILY_LIMITS.page);
    const resting = query.after ? [] : laterToday;
    const planned = query.after ? [] : noNextStep.slice(0, DAILY_LIMITS.noNextStep);
    const context: ILineContext = { now, timeZone, currency, locale, ...(await this.places([...page, ...resting])) };
    const show = (list: IDailyRow[]) => list.map((row) => this.toPublic(row, context, organization));

    const counts: IPublicDailyList["counts"] = {};
    for (const row of rows) counts[row.reasons[0].reason] = (counts[row.reasons[0].reason] ?? 0) + 1;

    return {
      today: zonedTime.calendarDate(now, timeZone),
      person: person ? { id: String(person._id), name: `${person.firstName} ${person.lastName}`.trim(), active: person.status !== UserStatus.Deactivated } : null,
      total: rows.length,
      counts,
      rows: show(page),
      nextCursor: remaining.length > page.length ? dailyCursor.encode(page[page.length - 1].position) : null,
      laterToday: show(resting),
      noNextStep: { count: noNextStep.length, rows: show(planned) },
      buyers: buyers.filter((buyer) => buyer.assignedUserId).length,
      ...(isOwner && { team: this.team(team, assigned, ownList ? buyers : [], debts, currency, String(user._id)) }),
    };
  }

  /**
   * One buyer, read again as their row opens (15 §4.5): why they are here
   * now, or what happened if they no longer are, the brief, and the next
   * follow-up already chosen. A phone number only when the buyer may be
   * contacted.
   */
  public async open(user: IUser, organization: IOrganization, buyerId: string, now = new Date()): Promise<IPublicOpenRow> {
    const { timezone: timeZone, currency, locale } = organization;
    const buyer = await Buyer.findOne({ _id: buyerId, ...buyerService.scopeFor(user) }).select(OPEN_FIELDS).lean<IOpenBuyer>();
    if (!buyer) throw new AppError(404, "Buyer not found.");
    const id = String(buyer._id);
    const [inspections, debts, contacts] = await Promise.all([
      Inspection.find({ buyerId: buyer._id, status: InspectionStatus.Scheduled }).select("buyerId estateId unitId scheduledAt").lean<DailyInspection[]>(),
      this.debts([buyer], now, timeZone),
      this.contacts([buyer._id], now),
    ]);
    const facts: IDailyFacts = { buyer, inspections, debts: debts.get(id) ?? [], contacts: contacts.get(id) ?? [] };
    const { rows, laterToday, noNextStep } = buildDailyList([facts], now, timeZone);
    const row = rows[0] ?? laterToday[0] ?? noNextStep[0] ?? null;
    const section = rows.length ? DailySection.Due : laterToday.length ? DailySection.LaterToday : noNextStep.length ? DailySection.NoNextStep : DailySection.None;

    const last = lastReached(facts);
    const happenedToday = last && zonedTime.calendarDate(last.at, timeZone) === zonedTime.calendarDate(now, timeZone) ? last : undefined;
    const [places, names] = await Promise.all([
      this.places(row ? [row] : [], { inspections, estateIds: buyer.interests?.estateIds ?? [] }),
      userService.namesByIds([buyer.aiSummary?.keptBy, happenedToday?.byUserId].filter((userId): userId is Types.ObjectId => Boolean(userId))),
    ]);
    const context: ILineContext = { now, timeZone, currency, locale, ...places };
    const purpose = row ? REASON_PURPOSE[row.reasons[0].reason] : undefined;
    const { stop, phoneE164 } = contactGate(buyer);
    return {
      section,
      row: row && this.toPublic(row, context, organization),
      ...(happenedToday && section !== DailySection.Due && { happened: happenedLine(happenedToday, names, timeZone) }),
      brief: briefFor(buyer, facts, names, context),
      purpose,
      followUp: followUpFor(buyer, purpose, now, timeZone),
      ...(row?.action === DailyAction.RecordOutcome && { afterNoShow: followUpFor(buyer, MessagePurpose.AfterNoShow, now, timeZone) }),
      contact: { ...(stop && { stop }), ...(phoneE164 && { phoneE164 }) },
    };
  }

  // The Owner's picker and lines (15 §3): who has buyers, whose access has
  // ended while they still have some, and the buyers nobody has.
  private team(
    team: Pick<IUser, "_id" | "firstName" | "lastName" | "status">[],
    assigned: { _id: Types.ObjectId | null; count: number }[],
    buyers: DailyBuyer[],
    debts: Map<string, IDailyDebt[]>,
    currency: string,
    callerId: string
  ): NonNullable<IPublicDailyList["team"]> {
    const count = new Map(assigned.map((row) => [String(row._id), row.count]));
    const people = team
      .filter((member) => String(member._id) !== callerId)
      .map((member): IDailyPerson => ({
        id: String(member._id),
        name: `${member.firstName} ${member.lastName}`.trim(),
        active: member.status !== UserStatus.Deactivated,
        buyers: count.get(String(member._id)) ?? 0,
      }))
      .filter((member) => member.active || member.buyers > 0);
    const nobodys = buyers.filter((buyer) => !buyer.assignedUserId);
    const owing = nobodys.filter((buyer) => debts.has(String(buyer._id)));
    const overdueMinor = owing.reduce((sum, buyer) => sum + debts.get(String(buyer._id))!.reduce((total, debt) => total + debt.overdueMinor, 0), 0);
    return {
      people,
      noRepOverdue: owing.length ? { buyers: owing.length, overdueMinor, currency } : null,
      noRepImported: nobodys.filter((buyer) => buyer.importBatchId).length,
      withoutAccess: people.filter((member) => !member.active),
    };
  }
}

export const dailyListService = new DailyListService();
