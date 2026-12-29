import { Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { BuyerStage } from "../buyer/enum";
import { Inspection } from "../inspection/entity";
import { InspectionStatus } from "../inspection/enum";
import { IInspection } from "../inspection/interface";
import { needsOutcome } from "../inspection/written";
import { InspectionDay } from "../inspectionDay/entity";
import { IInspectionDay } from "../inspectionDay/interface";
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
import { CallOutcome, MessageDirection, MessagePurpose, SystemEventType, TimelineKind } from "../timeline/enum";
import { ICallLog, IConversationMessage, ISystemEvent } from "../timeline/interface";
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
import { DailyBuyer, DailyInspection, IDailyContact, IDailyDebt, IDailyFacts, IDailyListQuery, IDailyPerson, IDailyRow, IOpenBuyer, IOpenRowQuery, IPublicDailyList, IPublicDailyRow, IPublicOpenRow } from "./interface";
import { buildDailyList, dailyCursor, mayNeedNextStep } from "./rules";
import { happenedLine, ILineContext, labelFor, lineFor, noteFor } from "./lines";
import { briefFor, lastReached } from "./brief";
import { followUpFor, REASON_PURPOSE } from "./followUp";
import { chatImportService } from "../chatImport/service";
import { marketConfig } from "../config/market";
import { playbookConfig } from "../config/playbook";
import { INSTALMENT_PURPOSES, MESSAGE_LIMITS, VISIT_PURPOSES } from "../buyerMessage/constants";
import { factsFor } from "../buyerMessage/facts";
import { IMessageAbout, IMessageContext, IMessageSale, IPublicQuestion, MessageVisit } from "../buyerMessage/interface";
import { chooseFacts, kindsFor, messageFor } from "../buyerMessage/message";
import { MessageLanguage } from "../buyerMessage/enum";
import { languageFrom } from "../buyerMessage/text";
import { receiptsToTell } from "../issuedReceipt/telling";
import { buyerService } from "../buyer/service";
import { contactGate } from "../buyer/contactGate";
import { buyerTimeZone } from "../buyer/timeZone";

const BUYER_FIELDS =
  "name phoneE164 stage source assignedUserId nextAction nextActionAt nextActionSetAt nextActionMoves lastContactAt enquiredAt preferredChannel optedOut optedOutAt locationType timezone countryCode hasSale paymentReminders paymentRemindersPausedUntil pauseReason importBatchId openMessages";
const OPEN_FIELDS = `${BUYER_FIELDS} budgetMinMinor budgetMaxMinor interests aiSummary messageDrafts`;

const DAY_MS = 86_400_000;

type OpenVisit = DailyInspection & MessageVisit & Pick<IInspection, "inspectionDayId" | "isOnDay" | "outcome">;
type ListVisit = DailyInspection & Pick<IInspection, "status" | "outcome" | "statusChangedAt" | "isOnDay">;
// A day more than the rule needs: the rule counts in the estate's own days.
const cameSince = (now: Date) => new Date(now.getTime() - (DAILY_LIMITS.cameDays + 1) * DAY_MS);

// When they last came. A visit recorded before its own time happened when it
// was recorded.
const lastCameAt = (visits: Pick<ListVisit, "status" | "scheduledAt" | "statusChangedAt">[], now: Date) =>
  visits
    .filter((visit) => visit.status === InspectionStatus.Completed)
    .map((visit) => (visit.scheduledAt > now ? (visit.statusChangedAt ?? now) : visit.scheduledAt))
    .reduce<Date | undefined>((last, at) => (!last || at > last ? at : last), undefined);

type ContactRow = Pick<ICallLog, "_id" | "kind" | "buyerId" | "occurredAt" | "actorUserId"> & Partial<Pick<IConversationMessage, "purpose">> & Partial<Pick<ICallLog, "outcome"> & Pick<IConversationMessage, "instalmentIds" | "inspectionId"> & Pick<ISystemEvent, "relatedEntityId">>;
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

  // Overdue sales that pending money doesn't cover, by buyer. For one buyer
  // (`every`) also each active sale with what a reminder may say about it,
  // overdue or not: due soon and due today are messages too (15 §6.1).
  private async money(buyers: DailyBuyer[], now: Date, timeZone: string, every = false): Promise<{ debts: Map<string, IDailyDebt[]>; sales: IMessageSale[] }> {
    const none = { debts: new Map<string, IDailyDebt[]>(), sales: [] };
    const withSale = buyers.filter((buyer) => buyer.hasSale);
    if (!withSale.length) return none;
    const today = zonedTime.calendarDate(now, timeZone);
    const sales = await Sale.find({ buyerId: { $in: withSale.map((buyer) => buyer._id) }, isActive: true }).select("buyerId unitId estateId").lean<SaleRow[]>();
    if (!sales.length) return none;
    const accounts = await SaleAccount.find({ saleId: { $in: sales.map((sale) => sale._id) }, isActive: true, isFullyPaid: false })
      .select("saleId instalments isActive isFullyPaid")
      .lean<ISaleAccount[]>();
    const accountBySale = new Map(accounts.map((account) => [String(account.saleId), account]));
    const overdue = accounts.map((account) => overdueOf(account, today)).filter((row): row is IOverdueRow => row !== null);
    const asked = every ? accounts : overdue;
    if (!asked.length) return none;

    const pending = await PaymentState.find({ currentSaleId: { $in: asked.map((row) => row.saleId) }, verificationStatus: VerificationStatus.PendingVerification })
      .select("currentSaleId amountMinor expectedInstalmentIds")
      .lean<IPaymentState[]>();
    const pendingBySale = group(pending, (row) => String(row.currentSaleId));
    const { uncovered } = splitCovered(overdue, new Map([...pendingBySale].map(([id, rows]) => [id, rows.reduce((sum, row) => sum + row.amountMinor, 0)])));

    const saleById = new Map(sales.map((sale) => [String(sale._id), sale]));
    const buyerById = new Map(withSale.map((buyer) => [String(buyer._id), buyer]));
    const eligibilityOf = (sale: SaleRow) =>
      reminderEligibility({ buyer: buyerById.get(String(sale.buyerId))!, account: accountBySale.get(String(sale._id)), pending: pendingBySale.get(String(sale._id)) ?? [], now, timeZone });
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
        eligibility: eligibilityOf(sale),
      };
    });
    return {
      debts: group(debts, (debt) => String(debt.sale.buyerId)),
      sales: every ? sales.map((sale) => ({ saleId: sale._id, estateId: sale.estateId, unitId: sale.unitId, eligibility: eligibilityOf(sale) })) : [],
    };
  }

  // The calls and messages logged with these buyers in the last 90 days, less
  // the messages said later not to have been sent: those count for nothing.
  private async contacts(buyerIds: Types.ObjectId[], now: Date) {
    if (!buyerIds.length) return new Map<string, IDailyContact[]>();
    const since = { buyerId: { $in: buyerIds }, occurredAt: { $gte: new Date(now.getTime() - DAILY_LIMITS.contactDays * DAY_MS) } };
    const found = await TimelineEvent.find({
      $or: [
        { ...since, kind: TimelineKind.Call },
        // Ours only: a message the buyer sent is not us reaching them.
        { ...since, kind: TimelineKind.ConversationMessage, direction: MessageDirection.Outbound },
        { ...since, kind: TimelineKind.SystemEvent, eventType: SystemEventType.MessageMarkedNotSent },
      ],
    })
      .select("kind buyerId occurredAt outcome purpose actorUserId instalmentIds inspectionId relatedEntityId")
      .lean<ContactRow[]>();
    const notSent = new Set(found.filter((row) => row.kind === TimelineKind.SystemEvent).map((row) => String(row.relatedEntityId)));
    const rows = found.filter((row) => row.kind !== TimelineKind.SystemEvent && !notSent.has(String(row._id)));
    return group(
      rows.map((row): IDailyContact => ({
        buyerId: row.buyerId,
        instalmentIds: row.instalmentIds,
        inspectionId: row.inspectionId,
        kind: row.kind === TimelineKind.ConversationMessage ? ContactKind.Message : row.outcome === CallOutcome.Answered ? ContactKind.AnsweredCall : ContactKind.MissedCall,
        at: row.occurredAt,
        byUserId: row.actorUserId,
        purpose: row.purpose,
      })),
      (row) => String(row.buyerId)
    );
  }

  // Plot labels and estate names for the rows shown, in two reads.
  private async places(rows: IDailyRow[], more: { inspections: Pick<DailyInspection, "estateId" | "unitId">[]; estateIds: Types.ObjectId[]; unitIds: Types.ObjectId[] } = { inspections: [], estateIds: [], unitIds: [] }) {
    const inspections = [...more.inspections, ...rows.flatMap((row) => row.reasons.map(({ inspection }) => inspection)).filter((inspection) => inspection !== undefined)];
    const unitIds = unique([...inspections.map((inspection) => inspection.unitId), ...rows.flatMap((row) => row.debts.map((debt) => debt.sale.unitId)), ...more.unitIds]);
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
    const zone = buyerTimeZone(buyer, organization.timezone);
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
      ...(zone && { timezone: zone }),
      ...((buyer.nextActionMoves ?? 0) >= DAILY_LIMITS.movesShown && { movedTimes: buyer.nextActionMoves }),
      ...(inspection && { inspectionId: String(inspection._id) }),
      ...(first.hasCame && { hasCame: true }),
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
    // And the buyers they opened a message to, whoever's they are (15 §8.2).
    const found = await Buyer.find(ownList ? { $or: [{ assignedUserId: { $in: [listUserId, null] } }, { "openMessages.userId": user._id }] } : { assignedUserId: listUserId })
      .select(BUYER_FIELDS)
      .lean<DailyBuyer[]>();
    const buyers = found.filter((buyer) => !buyer.assignedUserId || String(buyer.assignedUserId) === String(listUserId));
    const buyerIds = buyers.map((buyer) => buyer._id);
    // Those who may stand under "No next step": its words name the last visit
    // they came to, however long ago.
    const unplanned = buyers.filter(mayNeedNextStep).map((buyer) => buyer._id);

    const [inspections, { debts }, team, assigned, toTell] = await Promise.all([
      buyerIds.length
        ? Inspection.find({
            buyerId: { $in: buyerIds },
            $or: [
              { status: InspectionStatus.Scheduled },
              { status: InspectionStatus.Completed, isOnDay: true, scheduledAt: { $gte: cameSince(now) } },
              { status: InspectionStatus.Completed, buyerId: { $in: unplanned } },
            ],
          })
            .select("buyerId estateId unitId scheduledAt status statusChangedAt isOnDay outcome")
            .lean<ListVisit[]>()
        : Promise.resolve([] as ListVisit[]),
      this.money(buyers, now, timeZone),
      isOwner ? userService.listTeam() : Promise.resolve([]),
      isOwner ? Buyer.aggregate<{ _id: Types.ObjectId | null; count: number }>([{ $match: {} }, { $group: { _id: "$assignedUserId", count: { $sum: 1 } } }]) : Promise.resolve([]),
      query.after ? [] : receiptsToTell.lately(now),
    ]);
    const byStatus = (wanted: (visit: ListVisit) => boolean) => group(inspections.filter(wanted), (inspection) => String(inspection.buyerId));
    const scheduled = byStatus((visit) => visit.status === InspectionStatus.Scheduled);
    const came = byStatus((visit) => Boolean(visit.isOnDay) && needsOutcome(visit));
    const completed = byStatus((visit) => visit.status === InspectionStatus.Completed);
    const factsOf = (contacts: Map<string, IDailyContact[]>, list = buyers): IDailyFacts[] =>
      list.map((buyer) => {
        const id = String(buyer._id);
        return { buyer, inspections: scheduled.get(id) ?? [], came: came.get(id), lastCameAt: lastCameAt(completed.get(id) ?? [], now), debts: debts.get(id) ?? [], contacts: contacts.get(id) ?? [] };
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

    // This list's own buyers: the rep's, or for an Owner also nobody's.
    const own = new Set(buyers.map((buyer) => String(buyer._id)));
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
      questions: person || query.after ? [] : found.flatMap((buyer) => this.questionOf(buyer, user, now, timeZone) ?? []),
      receiptsToTell: toTell.filter((receipt) => own.has(receipt.buyerId)).map((receipt) => receiptsToTell.toPublic(receipt)),
      buyers: buyers.filter((buyer) => buyer.assignedUserId).length,
      ...(isOwner && { team: this.team(team, assigned, ownList ? buyers : [], debts, currency, String(user._id)) }),
    };
  }

  // This person's own unanswered "Did you send it?" for the buyer.
  private questionOf(buyer: DailyBuyer, user: IUser, now: Date, timeZone: string): IPublicQuestion | undefined {
    const mine = buyer.openMessages?.find((open) => String(open.userId) === String(user._id) && this.stillAsked(open.openedAt, now));
    if (!mine) return undefined;
    const { key, purpose, channel, openedAt } = mine;
    return { buyer: { id: String(buyer._id), name: buyer.name }, key, purpose, channel, openedAt, followUp: followUpFor(buyer, purpose, now, timeZone) };
  }

  private stillAsked(openedAt: Date, now: Date) {
    return openedAt.getTime() > now.getTime() - MESSAGE_LIMITS.questionDays * DAY_MS;
  }

  // One buyer and everything a row or a message about them is made from.
  private async gather(user: IUser, organization: IOrganization, buyerId: string, query: IOpenRowQuery, now: Date) {
    const { timezone: timeZone } = organization;
    const buyer = await Buyer.findOne({ _id: buyerId, ...buyerService.scopeFor(user) }).select(OPEN_FIELDS).lean<IOpenBuyer>();
    if (!buyer) throw new AppError(404, "Buyer not found.");
    const id = String(buyer._id);
    const playbook = buyer.optedOut ? undefined : playbookConfig.get(organization.country);
    const [{ visits, cameAt }, { debts, sales }, contacts, theirWords] = await Promise.all([
      this.visits(buyer._id, now),
      this.money([buyer], now, timeZone, true),
      this.contacts([buyer._id], now),
      playbook && !query.language ? chatImportService.buyersOwnWords(buyer._id, MESSAGE_LIMITS.languageMessages) : [],
    ]);
    const inspections = visits.filter((visit) => visit.status === InspectionStatus.Scheduled);
    const came = visits.filter((visit) => visit.isOnDay && needsOutcome(visit));
    const facts: IDailyFacts = { buyer, inspections, came, lastCameAt: cameAt, debts: debts.get(id) ?? [], contacts: contacts.get(id) ?? [] };
    const { rows, laterToday, noNextStep } = buildDailyList([facts], now, timeZone);
    const row = rows[0] ?? laterToday[0] ?? noNextStep[0] ?? null;
    const section = rows.length ? DailySection.Due : laterToday.length ? DailySection.LaterToday : noNextStep.length ? DailySection.NoNextStep : DailySection.None;
    const places = () =>
      this.places(row ? [row] : [], { inspections: visits, estateIds: [...(buyer.interests?.estateIds ?? []), ...sales.map((sale) => sale.estateId)], unitIds: sales.map((sale) => sale.unitId) });
    return {
      buyer,
      facts,
      row,
      section,
      visits,
      sales,
      places,
      playbook,
      purpose: row ? REASON_PURPOSE[row.reasons[0].reason] : undefined,
      language: query.language ?? (playbook && languageFrom(playbook, theirWords)) ?? MessageLanguage.English,
    };
  }

  /** What a message to this buyer would say now, for the AI's wording (15 §6). */
  public async messageSource(user: IUser, organization: IOrganization, buyerId: string, query: IOpenRowQuery, now = new Date()) {
    const { buyer, facts, visits, sales, places, playbook, purpose, language } = await this.gather(user, organization, buyerId, query, now);
    if (!playbook) return { buyer, language };
    const context = this.messageContext({ user, organization, buyer, visits, sales, contacts: facts.contacts, now, ...(await places()) });
    return { buyer, language, playbook, facts: chooseFacts(kindsFor(context, playbook), query.purpose, purpose) };
  }

  /**
   * One buyer, read again as their row opens (15 §4.5): why they are here
   * now, or what happened if they no longer are, the brief, and the next
   * follow-up already chosen. A phone number only when the buyer may be
   * contacted.
   */
  public async open(user: IUser, organization: IOrganization, buyerId: string, query: IOpenRowQuery = {}, now = new Date()): Promise<IPublicOpenRow> {
    const { timezone: timeZone, currency, locale } = organization;
    const { buyer, facts, row, section, visits, sales, places: readPlaces, playbook, purpose, language } = await this.gather(user, organization, buyerId, query, now);
    const market = marketConfig.get(organization.country);

    const last = lastReached(facts);
    const happenedToday = last && zonedTime.calendarDate(last.at, timeZone) === zonedTime.calendarDate(now, timeZone) ? last : undefined;
    const other = buyer.openMessages?.find((open) => String(open.userId) !== String(user._id) && this.stillAsked(open.openedAt, now));
    const question = this.questionOf(buyer, user, now, timeZone);
    const [places, names] = await Promise.all([
      readPlaces(),
      userService.namesByIds([buyer.aiSummary?.keptBy, happenedToday?.byUserId, other?.userId].filter((userId): userId is Types.ObjectId => Boolean(userId))),
    ]);
    const context: ILineContext = { now, timeZone, currency, locale, ...places };
    const gate = contactGate(buyer);
    const { stop, phoneE164 } = gate;
    const about = { user, organization, buyer, visits, sales, contacts: facts.contacts, now, ...places };
    return {
      section,
      row: row && this.toPublic(row, context, organization),
      ...(happenedToday && section !== DailySection.Due && { happened: happenedLine(happenedToday, names, timeZone) }),
      brief: briefFor(buyer, facts, names, context),
      purpose,
      followUp: followUpFor(buyer, purpose, now, timeZone),
      ...(row?.action === DailyAction.RecordOutcome && { afterNoShow: followUpFor(buyer, MessagePurpose.AfterNoShow, now, timeZone) }),
      contact: { ...(stop && { stop }), ...(phoneE164 && { phoneE164 }) },
      ...(playbook && market && {
        message: messageFor(buyer, gate, this.messageContext(about), playbook, market, { wanted: query.purpose, rowPurpose: purpose, language }),
      }),
      ...(question && { question }),
      ...(other && { openedByOther: { name: names.get(String(other.userId)) || "Someone", at: other.openedAt } }),
    };
  }

  // Their visits still to come or to record, and those that ended lately: a
  // message after one is offered for a week (15 §6.1).
  // Also when they last came, however long ago.
  // `openedAt`: when the message left the page, if not now.
  private async visits(buyerId: Types.ObjectId, now: Date, openedAt = now): Promise<{ visits: OpenVisit[]; cameAt?: Date }> {
    const since = new Date(now.getTime() - MESSAGE_LIMITS.afterVisitDays * DAY_MS);
    const found = await Inspection.find({
      buyerId,
      $or: [{ status: { $in: [InspectionStatus.Scheduled, InspectionStatus.Completed] } }, { status: InspectionStatus.NoShow, statusChangedAt: { $gte: since } }],
    })
      .select("buyerId estateId unitId scheduledAt status statusChangedAt inspectionDayId isOnDay outcome")
      .lean<OpenVisit[]>();
    const cameAt = lastCameAt(found, now);
    const visits = found.filter((visit) => visit.status !== InspectionStatus.Completed || (visit.statusChangedAt && visit.statusChangedAt >= since));
    // Where they meet, for one still to come on a group day (17 §B6).
    const onDays = visits.filter((visit) => visit.isOnDay && visit.status === InspectionStatus.Scheduled);
    if (!onDays.length) return { visits, cameAt };
    const days = await InspectionDay.find({ _id: { $in: onDays.map((visit) => visit.inspectionDayId!) } }).select("meetingPoint version changedAt").lean<Pick<IInspectionDay, "_id" | "meetingPoint" | "version" | "changedAt">[]>();
    const dayById = new Map(days.map((day) => [String(day._id), day]));
    const withDays = visits.map((visit) => {
      const day = visit.isOnDay && dayById.get(String(visit.inspectionDayId));
      return day ? { ...visit, day: { id: day._id, meetingPoint: day.meetingPoint, version: day.changedAt && day.changedAt > openedAt ? undefined : day.version } } : visit;
    });
    return { visits: withDays, cameAt };
  }

  private messageContext(input: {
    user: IUser;
    organization: IOrganization;
    buyer: IOpenBuyer;
    visits: MessageVisit[];
    sales: IMessageSale[];
    contacts: IDailyContact[];
    now: Date;
    units: Map<string, string>;
    estates: Map<string, string>;
  }): IMessageContext {
    const { user, organization, buyer, visits, sales, contacts, now, units, estates } = input;
    const after: readonly MessagePurpose[] = [MessagePurpose.AfterInspection, MessagePurpose.AfterNoShow];
    return {
      buyer: {
        name: buyer.name,
        timeZone: buyerTimeZone(buyer, organization.timezone),
        estateIds: buyer.interests?.estateIds ?? [],
        contacted: Boolean(buyer.lastContactAt) || buyer.stage !== BuyerStage.Enquiry,
      },
      repName: user.firstName,
      company: organization.name,
      now,
      timeZone: organization.timezone,
      currency: organization.currency,
      locale: organization.locale,
      visits,
      answeredVisits: new Set(contacts.filter((contact) => contact.inspectionId && contact.purpose && after.includes(contact.purpose as MessagePurpose)).map((contact) => String(contact.inspectionId))),
      sales,
      units,
      estates,
    };
  }

  /** What a message of this kind is about now, kept with it: ids only. */
  public async about(user: IUser, organization: IOrganization, buyerId: string, purpose: MessagePurpose, openedAt?: Date, now = new Date()): Promise<IMessageAbout> {
    const instalment = INSTALMENT_PURPOSES.includes(purpose);
    if (!instalment && !VISIT_PURPOSES.includes(purpose)) return {};
    const buyer = await Buyer.findOne({ _id: buyerId, ...buyerService.scopeFor(user) }).select(OPEN_FIELDS).lean<IOpenBuyer>();
    if (!buyer) return {};
    const [{ visits }, { sales }] = await Promise.all([instalment ? { visits: [] } : this.visits(buyer._id, now, openedAt), instalment ? this.money([buyer], now, organization.timezone, true) : { sales: [] }]);
    const context = this.messageContext({ user, organization, buyer, visits, sales, contacts: [], now, units: new Map(), estates: new Map() });
    return factsFor(purpose, context, [], "")?.about ?? {};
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
