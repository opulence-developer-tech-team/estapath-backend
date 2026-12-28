import crypto from "crypto";
import { Types } from "mongoose";
import { asOrganization } from "../helpers/context";
import { at, day, equalTerms, naira, realTime } from "../helpers/ledger";
import { PASSWORD, uniqueEmail } from "../helpers/api";
import { Organization } from "../../src/organization/entity";
import { OrganizationCreatedVia } from "../../src/organization/enum";
import { User } from "../../src/user/entity";
import { Permission, Role, UserStatus } from "../../src/user/enum";
import { userService } from "../../src/user/service";
import { auditEventService } from "../../src/auditEvent/service";
import { AuditAction, AuditEntity } from "../../src/auditEvent/enum";
import { authUtil } from "../../src/utils/auth";
import { transactionUtil } from "../../src/utils/transaction";
import { Estate } from "../../src/estate/entity";
import { Unit } from "../../src/unit/entity";
import { UnitType } from "../../src/unit/enum";
import { Buyer } from "../../src/buyer/entity";
import { BuyerLocationType, BuyerSource, BuyerStage, LostReason } from "../../src/buyer/enum";
import { advanceStage, setManualStage } from "../../src/buyer/stage";
import { buyerAttributionService } from "../../src/buyerAttribution/service";
import { AttributionPlatform, CapturedVia } from "../../src/buyerAttribution/enum";
import { Campaign } from "../../src/campaign/entity";
import { CampaignPlatform, DestinationChannel, LeadCaptureMethod } from "../../src/campaign/enum";
import { Inspection } from "../../src/inspection/entity";
import { InspectionStatus, InspectionType } from "../../src/inspection/enum";
import { timelineService } from "../../src/timeline/service";
import { CallDirection, CallOutcome, CallSource, DeliveryStatus, DraftSource, MessageChannel, MessageDirection, MessagePurpose, SystemEventType, TimelineActorType } from "../../src/timeline/enum";
import { ledgerService } from "../../src/ledger/service";
import { ILedgerActor } from "../../src/ledger/interface";
import { PaymentMethod } from "../../src/payment/enum";
import { CancelBuyerStage } from "../../src/sale/enum";
import { AiSuggestion } from "../../src/aiSuggestion/entity";
import { AiSuggestionKind, AiSuggestionStatus } from "../../src/aiSuggestion/enum";
import { AiModel } from "../../src/llm/enum";

// Builds the company of docs/architecture/16-metrics-design.md §13 by doing
// what the app does, at the minute it was done, through the app's own ledger
// and stage services. Times are Lagos time (UTC+1, no daylight saving).

const lagos = (when: string) => new Date(`${when.replace(" ", "T")}:00.000+01:00`);

interface INewBuyer {
  name: string;
  source: BuyerSource;
  rep?: Types.ObjectId;
  campaign?: { _id: Types.ObjectId; platform: AttributionPlatform };
  // The minute they enquired, and were added.
  on: string;
}

interface INewSale {
  buyer: Types.ObjectId;
  on: string;
  saleDate: string;
  price: number;
  deposit: number;
  instalments: number;
  firstDue: string;
}

// One company and the things that can happen in it.
export class World {
  public organizationId!: Types.ObjectId;
  public ownerEmail = uniqueEmail("owner");
  public emails = new Map<string, string>();
  public actor!: ILedgerActor;
  private estateId!: Types.ObjectId;
  private counter = 0;

  public inOrg = <T>(fn: () => PromiseLike<T>) => asOrganization(this.organizationId, fn);

  public static async create(name: string, since: string) {
    const world = new World();
    at(lagos(since).toISOString());
    const organization = await Organization.create({ name, country: "NG", currency: "NGN", timezone: "Africa/Lagos", locale: "en-NG", createdVia: OrganizationCreatedVia.Seed });
    world.organizationId = organization._id;
    const owner = await world.person("Ngozi", Role.OwnerAdmin);
    world.actor = { _id: owner, role: Role.OwnerAdmin, permissions: [] };
    world.estateId = (await world.inOrg(() => Estate.create({ name: "Palm Grove", createdBy: owner })))._id;
    return world;
  }

  public async person(firstName: string, role = Role.SalesRep) {
    const email = role === Role.OwnerAdmin && !this.actor ? this.ownerEmail : uniqueEmail(firstName.toLowerCase());
    this.emails.set(firstName, email);
    const passwordHash = await authUtil.hashPassword(PASSWORD);
    const user = await this.inOrg(() =>
      User.create({ organizationId: this.organizationId, firstName, lastName: "Test", email, passwordHash, role, permissions: role === Role.SalesRep ? [Permission.RecordPayments] : [], status: UserStatus.Active, emailVerified: true })
    );
    return user._id;
  }

  // As the Team page does it: the change and its line in the activity log.
  public changeRole(userId: Types.ObjectId, to: Role, on: string) {
    return this.tx(on, async (session) => {
      const user = (await User.findById(userId).session(session))!;
      const from = user.role;
      await userService.setRole(user, to, session);
      await auditEventService.record({ action: AuditAction.UserRoleChanged, entity: AuditEntity.User, entityId: userId, details: { from, to } }, session);
    });
  }

  public async deactivate(userId: Types.ObjectId, on: string) {
    at(lagos(on).toISOString());
    await this.inOrg(() => User.updateOne({ _id: userId }, { $set: { status: UserStatus.Deactivated, deactivatedAt: new Date() } }));
  }

  private tx<T>(on: string, fn: (session: Parameters<Parameters<typeof transactionUtil.run>[0]>[0]) => Promise<T>) {
    at(lagos(on).toISOString());
    return this.inOrg(() => transactionUtil.run(fn));
  }

  public buyer(input: INewBuyer, imported = false) {
    return this.tx(input.on, async (session) => {
      const now = new Date();
      const [buyer] = await Buyer.create(
        [
          {
            name: input.name, nameLower: input.name.toLowerCase(), phoneE164: `+23480${String(30_000_000 + ++this.counter)}`, source: input.source, campaignId: input.campaign?._id,
            locationType: BuyerLocationType.InCountry, countryCode: "NG", timezone: "Africa/Lagos", currency: "NGN", stage: BuyerStage.Enquiry, stageChangedAt: now, enquiredAt: now,
            // An import gives nobody a rep; the Owner does, after.
            assignedUserId: input.rep, createdBy: this.actor._id, ...(imported && { importBatchId: new Types.ObjectId(), importRef: "row 1" }),
          },
        ],
        { session }
      );
      const data = { stage: BuyerStage.Enquiry, source: input.source, ...(input.rep && { assignedUserId: String(input.rep) }) };
      await timelineService.recordSystem([{ buyerId: buyer._id, eventType: SystemEventType.BuyerCreated, data }], session);
      if (input.campaign) await buyerAttributionService.record({ buyerId: buyer._id, platform: input.campaign.platform, capturedVia: CapturedVia.Manual, campaignId: input.campaign._id }, session);
      return buyer._id;
    });
  }

  public assign(buyerId: Types.ObjectId, to: Types.ObjectId, on: string) {
    return this.tx(on, async (session) => {
      const buyer = (await Buyer.findById(buyerId).session(session))!;
      const from = buyer.assignedUserId;
      buyer.set({ assignedUserId: to });
      await buyer.save({ session });
      await timelineService.recordSystem([{ buyerId, eventType: SystemEventType.Assigned, data: { ...(from && { fromUserId: String(from) }), toUserId: String(to) } }], session);
    });
  }

  public stage(buyerId: Types.ObjectId, stage: BuyerStage, on: string) {
    return this.tx(on, async (session) =>
      setManualStage((await Buyer.findById(buyerId).session(session))!, { stage, ...(stage === BuyerStage.Lost && { lostReason: Object.values(LostReason)[0] }) }, session)
    );
  }

  public nextAction(buyerId: Types.ObjectId, on: string, due: string) {
    return this.tx(on, async (session) => {
      await Buyer.updateOne({ _id: buyerId }, { $set: { nextAction: "Call", nextActionAt: lagos(due) } }, { session });
    });
  }

  public remove(buyerId: Types.ObjectId, on: string) {
    return this.tx(on, async (session) => (await Buyer.findById(buyerId).session(session))!.softDelete(this.actor._id, session));
  }

  public call(buyerId: Types.ObjectId, by: Types.ObjectId, on: string, outcome = CallOutcome.Answered) {
    return this.tx(on, (session) =>
      timelineService.addCall(
        { buyerId, actorType: TimelineActorType.User, actorUserId: by, occurredAt: new Date(), startedAt: new Date(), direction: CallDirection.Outbound, outcome, source: CallSource.ManualLog } as Parameters<typeof timelineService.addCall>[0],
        session
      )
    );
  }

  public async message(buyerId: Types.ObjectId, by: Types.ObjectId, on: string, purpose = MessagePurpose.FirstContact, saleId?: Types.ObjectId, direction = MessageDirection.Outbound) {
    const sent = await this.tx(on, (session) =>
      timelineService.addMessage(
        {
          buyerId, actorType: TimelineActorType.User, actorUserId: by, authorUserId: by, occurredAt: new Date(), direction, channel: MessageChannel.WhatsApp,
          body: "Hello", deliveryStatus: DeliveryStatus.LoggedByRep, purpose, saleId, draftSource: DraftSource.Template, edited: false, sendKey: crypto.randomUUID(), before: {}, after: {},
        },
        session
      )
    );
    return sent._id;
  }

  public notSent(buyerId: Types.ObjectId, messageId: Types.ObjectId, on: string) {
    return this.tx(on, (session) =>
      timelineService.recordSystem([{ buyerId, eventType: SystemEventType.MessageMarkedNotSent, relatedEntity: "ConversationMessage", relatedEntityId: messageId }], session)
    );
  }

  public book(buyerId: Types.ObjectId, by: Types.ObjectId, on: string, visit: string) {
    return this.tx(on, async (session) => {
      const buyer = (await Buyer.findById(buyerId).session(session))!;
      const [inspection] = await Inspection.create(
        [{ buyerId, estateId: this.estateId, type: InspectionType.Physical, scheduledAt: lagos(visit), timezone: "Africa/Lagos", status: InspectionStatus.Scheduled, statusChangedAt: new Date(), handledByUserId: by, createdBy: by }],
        { session }
      );
      await timelineService.recordSystem([{ buyerId, eventType: SystemEventType.InspectionScheduled, data: { inspectionId: String(inspection._id) }, relatedEntity: "Inspection", relatedEntityId: inspection._id }], session);
      await advanceStage(buyer, BuyerStage.InspectionScheduled, "inspection", session);
      return inspection._id;
    });
  }

  public moveVisit(inspectionId: Types.ObjectId, on: string, visit: string) {
    return this.tx(on, async (session) => {
      const inspection = (await Inspection.findById(inspectionId).session(session))!;
      inspection.set({ scheduledAt: lagos(visit) });
      await inspection.save({ session });
      await timelineService.recordSystem([{ buyerId: inspection.buyerId, eventType: SystemEventType.InspectionScheduled, data: { inspectionId: String(inspectionId), rescheduled: true }, relatedEntity: "Inspection", relatedEntityId: inspectionId }], session);
    });
  }

  public visit(inspectionId: Types.ObjectId, status: InspectionStatus, on: string) {
    return this.tx(on, async (session) => {
      const inspection = (await Inspection.findById(inspectionId).session(session))!;
      inspection.set({ status, statusChangedAt: new Date(), ...(status === InspectionStatus.Cancelled && { cancelReason: "Rain" }) });
      await inspection.save({ session });
      await timelineService.recordSystem([{ buyerId: inspection.buyerId, eventType: SystemEventType.InspectionStatusChanged, data: { inspectionId: String(inspectionId), status }, relatedEntity: "Inspection", relatedEntityId: inspectionId }], session);
      if (status === InspectionStatus.Completed) await advanceStage((await Buyer.findById(inspection.buyerId).session(session))!, BuyerStage.InspectionCompleted, "inspection", session);
    });
  }

  public async unit(label: string, price: number) {
    const unit = await this.inOrg(() =>
      Unit.create({ estateId: this.estateId, label, type: UnitType.Plot, size: { value: 450, unit: "sqm" }, priceMinor: naira(price), currency: "NGN", createdBy: this.actor._id })
    );
    return unit._id;
  }

  public async sale(input: INewSale) {
    at(lagos(input.on).toISOString());
    const unitId = await this.unit(`Plot ${++this.counter}`, input.price);
    const { sale } = await this.inOrg(() =>
      ledgerService.createSale(this.actor, { buyerId: String(input.buyer), unitId: String(unitId), saleDate: input.saleDate, firstDueDate: input.firstDue, terms: equalTerms(naira(input.deposit), input.instalments) })
    );
    return sale._id;
  }

  // Recorded and, unless it stays pending, confirmed at the same minute.
  public async pay(buyerId: Types.ObjectId, saleId: Types.ObjectId, on: string, paidOn: string, amount: number, confirmed = true) {
    at(lagos(on).toISOString());
    const recorded = await this.inOrg(() =>
      ledgerService.recordPayment(this.actor, { amountMinor: naira(amount), paidAt: day(paidOn), method: PaymentMethod.BankTransfer, buyerId: String(buyerId), saleId: String(saleId) })
    );
    const id = recorded._id;
    if (confirmed) await this.inOrg(() => ledgerService.confirm(this.actor, { paymentId: String(id) }));
    return id;
  }

  public reverse(paymentId: Types.ObjectId, amount: number, on: string) {
    at(lagos(on).toISOString());
    return this.inOrg(() => ledgerService.reverse(this.actor, { paymentId: String(paymentId), amountMinor: naira(amount), reason: "Bank recall" }));
  }

  public refund(paymentId: Types.ObjectId, amount: number, on: string, paidOut: string, fromInstalments = true) {
    at(lagos(on).toISOString());
    return this.inOrg(() =>
      ledgerService.refund(this.actor, { paymentId: String(paymentId), amountMinor: naira(amount), method: PaymentMethod.BankTransfer, payoutReference: "OUT-1", paidOutAt: day(paidOut), reason: "Money returned", fromInstalments })
    );
  }

  public cancel(saleId: Types.ObjectId, on: string) {
    at(lagos(on).toISOString());
    return this.inOrg(() => ledgerService.cancelSale(this.actor, { saleId: String(saleId), reason: "Changed their mind", buyerStage: CancelBuyerStage.Negotiation }));
  }

  public campaign(name: string, platform: CampaignPlatform, refCode: string, spent: number) {
    return this.inOrg(() =>
      Campaign.create({ name, platform, refCode, destinationChannel: DestinationChannel.WhatsApp, destinationPhoneE164: "+2348031234567", leadCaptureMethod: LeadCaptureMethod.TrackedLink, adSpendMinor: naira(spent), currency: "NGN", createdBy: this.actor._id })
    );
  }

  public suggestion(kind: AiSuggestionKind, status: AiSuggestionStatus, on: string, expires: string, decidedBy?: Types.ObjectId) {
    at(lagos(on).toISOString());
    return this.inOrg(() =>
      AiSuggestion.create({
        kind, subjectEntity: "Buyer", subjectId: new Types.ObjectId(), aiRunId: new Types.ObjectId(), llmModel: Object.values(AiModel)[0], schemaVersion: 1, status, expiresAt: lagos(expires),
        ...(kind === AiSuggestionKind.ReceiptMatch ? { receipt: { isReceipt: true } } : { draft: { words: "Hello" } }), ...(decidedBy && { decidedBy, decidedAt: new Date() }),
      })
    );
  }
}

// §13.1 to §13.3, 13.7.
export const buildDataset = async () => {
  const w = await World.create("QA Metrics Homes", "2026-05-28 09:00");
  const [ada, bayo, chidi] = [await w.person("Ada"), await w.person("Bayo"), await w.person("Chidi")];
  const lekki = await w.campaign("Lekki Launch", CampaignPlatform.Facebook, "LEK01", 300_000);
  await w.campaign("Abuja Reels", CampaignPlatform.Instagram, "ABJ01", 200_000);
  const fromLekki = { _id: lekki._id, platform: AttributionPlatform.Facebook };

  // June
  const amaka = await w.buyer({ name: "Amaka", source: BuyerSource.Facebook, campaign: fromLekki, rep: ada, on: "2026-06-02 09:00" });
  await w.call(amaka, ada, "2026-06-02 11:00");
  await w.stage(amaka, BuyerStage.Qualified, "2026-06-03 10:00");
  const i1 = await w.book(amaka, ada, "2026-06-04 10:00", "2026-06-06 10:00");
  await w.visit(i1, InspectionStatus.Completed, "2026-06-06 12:00");
  const bola = await w.buyer({ name: "Bola", source: BuyerSource.Instagram, rep: bayo, on: "2026-06-10 10:00" });
  await w.message(bola, bayo, "2026-06-10 14:00");
  await w.stage(bola, BuyerStage.Qualified, "2026-06-12 10:00");
  const s1 = await w.sale({ buyer: amaka, on: "2026-06-15 10:00", saleDate: "2026-06-15", price: 10_000_000, deposit: 4_000_000, instalments: 3, firstDue: "2026-07-15" });
  const p1 = await w.pay(amaka, s1, "2026-06-15 11:00", "2026-06-15", 4_000_000);
  await w.stage(bola, BuyerStage.Contacted, "2026-06-20 10:00");
  const chike = await w.buyer({ name: "Chike", source: BuyerSource.WhatsApp, rep: chidi, on: "2026-06-30 23:50" });

  // July
  const dami = await w.buyer({ name: "Dami", source: BuyerSource.Referral, on: "2026-07-01 00:10" });
  await w.call(chike, chidi, "2026-07-01 09:50");
  await w.assign(bola, ada, "2026-07-01 10:00");
  const efe = await w.buyer({ name: "Efe", source: BuyerSource.Facebook, campaign: fromLekki, on: "2026-07-05 08:00" });
  await w.stage(bola, BuyerStage.Qualified, "2026-07-05 09:00");
  await w.assign(efe, ada, "2026-07-05 20:00");
  const unsent = await w.message(efe, ada, "2026-07-05 20:30");
  await w.notSent(efe, unsent, "2026-07-05 20:35");
  await w.call(efe, ada, "2026-07-06 08:00");
  const i3 = await w.book(efe, ada, "2026-07-07 10:00", "2026-07-09 10:00");
  const i2 = await w.book(bola, ada, "2026-07-08 10:00", "2026-07-11 10:00");
  await w.moveVisit(i3, "2026-07-08 11:00", "2026-07-14 10:00");
  await w.reverse(p1, 1_000_000, "2026-07-10 10:00");
  await w.visit(i2, InspectionStatus.Completed, "2026-07-11 12:00");
  const funmi = await w.buyer({ name: "Funmi", source: BuyerSource.WalkIn, rep: bayo, on: "2026-07-12 14:00" });
  const i4 = await w.book(funmi, bayo, "2026-07-13 10:00", "2026-07-15 10:00");
  await w.visit(i3, InspectionStatus.Completed, "2026-07-14 12:00");
  await w.pay(amaka, s1, "2026-07-15 11:00", "2026-07-15", 2_000_000);
  await w.visit(i4, InspectionStatus.NoShow, "2026-07-15 12:00");
  await w.message(amaka, ada, "2026-07-17 10:00", MessagePurpose.InstalmentOverdue, s1);
  const s3 = await w.sale({ buyer: bola, on: "2026-07-20 10:00", saleDate: "2026-07-20", price: 7_000_000, deposit: 3_000_000, instalments: 1, firstDue: "2026-08-20" });
  const p5 = await w.pay(bola, s3, "2026-07-20 11:00", "2026-07-20", 3_000_000);
  await w.nextAction(funmi, "2026-07-20 12:00", "2026-08-01 09:00");
  await w.stage(funmi, BuyerStage.Lost, "2026-07-20 13:00");
  const lola = await w.buyer({ name: "Lola", source: BuyerSource.PhoneCall, rep: ada, on: "2026-07-25 12:00" });
  await w.pay(amaka, s1, "2026-07-25 15:00", "2026-07-25", 1_000_000);
  await w.stage(lola, BuyerStage.Qualified, "2026-07-28 10:00");
  const i7 = await w.book(lola, ada, "2026-07-30 10:00", "2026-08-01 10:00");

  // August
  await w.visit(i7, InspectionStatus.Completed, "2026-08-01 12:00");
  const gbenga = await w.buyer({ name: "Gbenga", source: BuyerSource.Import, on: "2026-08-03 10:00" }, true);
  await w.assign(gbenga, bayo, "2026-08-03 10:01");
  const s4 = await w.sale({ buyer: gbenga, on: "2026-08-03 10:02", saleDate: "2026-06-10", price: 8_000_000, deposit: 2_000_000, instalments: 3, firstDue: "2026-07-10" });
  await w.pay(gbenga, s4, "2026-08-03 10:03", "2026-06-10", 2_000_000);
  const halima = await w.buyer({ name: "Halima", source: BuyerSource.Facebook, campaign: fromLekki, rep: chidi, on: "2026-08-04 09:00" });
  await w.call(halima, chidi, "2026-08-04 13:00");
  const musa = await w.buyer({ name: "Musa", source: BuyerSource.TikTok, rep: bayo, on: "2026-08-05 01:00" });
  await w.message(musa, bayo, "2026-08-05 09:00");
  await w.message(gbenga, bayo, "2026-08-05 09:30", MessagePurpose.InstalmentOverdue, s4);
  await w.cancel(s3, "2026-08-05 10:00");
  const kemi = await w.buyer({ name: "Kemi", source: BuyerSource.Facebook, rep: ada, on: "2026-08-06 10:00" });
  await w.remove(kemi, "2026-08-07 10:00");
  await w.refund(p5, 2_500_000, "2026-08-08 10:00", "2026-08-08");
  const jide = await w.buyer({ name: "Jide", source: BuyerSource.X, rep: ada, on: "2026-08-10 10:00" });
  await w.message(jide, ada, "2026-08-10 11:00");
  await w.stage(jide, BuyerStage.Qualified, "2026-08-10 11:30");
  await w.stage(jide, BuyerStage.Contacted, "2026-08-10 11:35");
  await w.assign(halima, bayo, "2026-08-10 12:00");
  await w.deactivate(chidi, "2026-08-10 12:30");
  const s2 = await w.sale({ buyer: amaka, on: "2026-08-12 10:00", saleDate: "2026-08-12", price: 4_000_000, deposit: 4_000_000, instalments: 0, firstDue: "2026-08-12" });
  await w.pay(amaka, s2, "2026-08-12 11:00", "2026-08-12", 4_000_000);
  await w.stage(halima, BuyerStage.Qualified, "2026-08-14 10:00");
  const i5 = await w.book(halima, bayo, "2026-08-15 10:00", "2026-08-19 10:00");
  const i6 = await w.book(musa, bayo, "2026-08-16 10:00", "2026-08-18 10:00");
  await w.visit(i6, InspectionStatus.Cancelled, "2026-08-17 10:00");
  await w.message(amaka, ada, "2026-08-18 09:00", MessagePurpose.InstalmentOverdue, s1);
  const ify = await w.buyer({ name: "Ify", source: BuyerSource.Other, rep: bayo, on: "2026-08-18 10:00" });
  await w.nextAction(ify, "2026-08-18 10:05", "2026-08-19 09:00");
  await w.nextAction(halima, "2026-08-18 10:10", "2026-08-20 09:00");
  const unsentReminder = await w.message(gbenga, bayo, "2026-08-19 09:00", MessagePurpose.InstalmentOverdue, s4);
  await w.notSent(gbenga, unsentReminder, "2026-08-19 09:05");
  await w.visit(i5, InspectionStatus.Completed, "2026-08-19 12:00");
  const p4 = await w.pay(amaka, s1, "2026-08-19 15:00", "2026-08-19", 500_000, false);
  const nkem = await w.buyer({ name: "Nkem", source: BuyerSource.Facebook, campaign: fromLekki, rep: ada, on: "2026-08-20 11:00" });

  const { ReceiptMatch, DraftMessage } = AiSuggestionKind;
  const { Accepted, Edited, Rejected, Pending } = AiSuggestionStatus;
  await w.suggestion(ReceiptMatch, Accepted, "2026-08-02 10:00", "2026-08-16 10:00", bayo);
  await w.suggestion(ReceiptMatch, Accepted, "2026-08-03 10:00", "2026-08-17 10:00", bayo);
  await w.suggestion(ReceiptMatch, Edited, "2026-08-04 10:00", "2026-08-18 10:00", ada);
  await w.suggestion(DraftMessage, Accepted, "2026-08-04 11:00", "2026-08-18 11:00", ada);
  await w.suggestion(DraftMessage, Edited, "2026-08-05 11:00", "2026-08-19 11:00", ada);
  await w.suggestion(DraftMessage, Rejected, "2026-08-06 11:00", "2026-08-20 09:00", bayo);
  await w.suggestion(DraftMessage, Pending, "2026-08-05 12:00", "2026-08-19 12:00"); // past its date
  await w.suggestion(DraftMessage, Pending, "2026-08-18 12:00", "2026-09-01 12:00");

  // Another company, as busy as it can be. Nothing of it may ever appear.
  const other = await World.create("QA Other Homes", "2026-05-28 09:00");
  const stranger = await other.person("Stranger");
  for (const [index, date] of ["2026-06-02", "2026-06-15", "2026-07-05", "2026-07-20", "2026-08-04", "2026-08-12", "2026-08-18"].entries()) {
    const buyer = await other.buyer({ name: `Other ${index}`, source: BuyerSource.Facebook, rep: stranger, on: `${date} 09:00` });
    await other.call(buyer, stranger, `${date} 10:00`);
    const visit = await other.book(buyer, stranger, `${date} 10:30`, `${date} 11:00`);
    await other.visit(visit, InspectionStatus.Completed, `${date} 11:30`);
    const sale = await other.sale({ buyer, on: `${date} 12:00`, saleDate: date, price: 77_777_777, deposit: 7_777_777, instalments: 1, firstDue: date });
    await other.pay(buyer, sale, `${date} 13:00`, date, 7_777_777);
    await other.message(buyer, stranger, `${date} 14:00`, MessagePurpose.InstalmentOverdue, sale);
    await other.suggestion(ReceiptMatch, Accepted, `${date} 15:00`, "2026-12-01 10:00", stranger);
  }
  realTime();

  return {
    world: w,
    other,
    users: { ada, bayo, chidi },
    buyers: { amaka, bola, chike, dami, efe, funmi, lola, gbenga, halima, musa, jide, ify, nkem, kemi },
    sales: { s1, s2, s3, s4 },
    payments: { p1, p4, p5 },
    campaigns: { lekki: lekki._id },
  };
};
export type Dataset = Awaited<ReturnType<typeof buildDataset>>;

// §13.6. `move` takes it from the 4 July reading to the 31 July one.
export const buildMoved = async () => {
  const w = await World.create("QA Moved Homes", "2026-05-28 09:00");
  const [emeka, zainab] = [await w.person("Emeka"), await w.person("Zainab")];
  const tunde = await w.buyer({ name: "Tunde", source: BuyerSource.Referral, rep: emeka, on: "2026-06-02 09:00" });
  const sale = await w.sale({ buyer: tunde, on: "2026-06-10 10:00", saleDate: "2026-06-10", price: 6_000_000, deposit: 2_000_000, instalments: 2, firstDue: "2026-07-10" });
  await w.pay(tunde, sale, "2026-06-10 11:00", "2026-06-10", 2_000_000);
  realTime();
  return {
    world: w,
    users: { emeka, zainab },
    tunde,
    move: async () => {
      await w.assign(tunde, zainab, "2026-07-05 10:00");
      await w.pay(tunde, sale, "2026-07-10 11:00", "2026-07-10", 2_000_000);
      realTime();
    },
  };
};
