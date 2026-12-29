import { ClientSession, Types } from "mongoose";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { auditEventService } from "../auditEvent/service";
import { Buyer } from "../buyer/entity";
import { buyerRef } from "../buyer/ref";
import { IBuyer } from "../buyer/interface";
import { buyerService } from "../buyer/service";
import { Estate } from "../estate/entity";
import { companyLogoService } from "../organization/logo";
import { IOrganization } from "../organization/interface";
import { Payment } from "../payment/entity";
import { IPayment } from "../payment/interface";
import { PaymentEvent } from "../paymentEvent/entity";
import { IPaymentEvent } from "../paymentEvent/interface";
import { PaymentState } from "../paymentState/entity";
import { IPaymentState } from "../paymentState/interface";
import { Sale } from "../sale/entity";
import { ISale } from "../sale/interface";
import { SaleAccount } from "../saleAccount/entity";
import { PaperPurpose, SystemEventType } from "../timeline/enum";
import { timelineService } from "../timeline/service";
import { Unit } from "../unit/entity";
import { User } from "../user/entity";
import { Role } from "../user/enum";
import { IUser } from "../user/interface";
import { AppError, isDuplicateKeyError } from "../utils/error";
import { MessageResponse } from "../utils/enum";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import { ISSUED_RECEIPT, NO_RECEIPT_WORDS } from "./constants";
import { IssuedReceipt, IssuedReceiptParty } from "./entity";
import { ReceiptReason, ReceiptStanding } from "./enum";
import { IReceiptSale, receiptFacts, whyNoReceipt } from "./facts";
import { IIssuedReceipt, IIssuedReceiptParty, IListedReceipt, IFoundReceipt, IMakeReceiptBody, IPaymentReceipts, IPublicIssuedReceipt, IReceiptNames } from "./interface";
import { LAYOUTS } from "./layouts";
import { paperService } from "../papers/service";
import { PaperKind } from "../papers/enum";
import { receiptNumber } from "./number";
import { receiptsToTell } from "./telling";
import { isStillTrue, standingOf } from "./truth";
import { PaperBuyer, paperMessage } from "./words";

const PAYMENT_NOT_FOUND = "Payment not found.";
const RECEIPT_NOT_FOUND = "Receipt not found.";
const same = (a?: unknown, b?: unknown) => String(a ?? "") === String(b ?? "");
const fullName = (user?: Pick<IUser, "firstName" | "lastName"> | null) => (user ? `${user.firstName} ${user.lastName}`.trim() : "");
const refuse = (words: string) => new AppError(409, words, MessageResponse.Conflict);

type Names = Pick<IIssuedReceiptParty, "buyerName" | "confirmedByName" | "anonymisedAt">;
interface IBook {
  payment: IPayment;
  state: IPaymentState;
  events: IPaymentEvent[];
  receipts: IIssuedReceipt[];
}

const namesOn = (party: Names): IReceiptNames => ({ buyerName: party.buyerName, confirmedByName: party.confirmedByName, isAnonymised: Boolean(party.anonymisedAt) });

/**
 * Receipts we give a buyer (17 Part A). One is made when a person asks, from
 * the ledger's own figures, and never changes; whether it is still true is
 * worked out from the payment each time. Making or reading one writes
 * nothing to a payment, a sale, a balance or a stage.
 *
 * A receipt is opened by its own buyer, not by its payment: when a payment
 * moves to another rep's buyer, the new rep never sees the first receipt.
 */
class IssuedReceiptService {
  // The payment, its state, its history and its receipts, in one round trip.
  private async book(paymentId: string, session?: ClientSession): Promise<IBook> {
    const id = new Types.ObjectId(paymentId);
    const organizationId = requestContext.getOrganizationId();
    const about = (from: string, sort: Record<string, 1 | -1>, as: string) => ({ $lookup: { from, pipeline: [{ $match: { organizationId, paymentId: id } }, { $sort: sort }], as } });
    const [found] = await Payment.aggregate<IPayment & { states: IPaymentState[]; events: IPaymentEvent[]; receipts: IIssuedReceipt[] }>([
      { $match: { _id: id } },
      about(PaymentState.collection.name, { _id: 1 }, "states"),
      about(PaymentEvent.collection.name, { sequence: 1 }, "events"),
      about(IssuedReceipt.collection.name, { version: -1 }, "receipts"),
    ]).session(session ?? null);
    if (!found?.states[0]) throw new AppError(404, PAYMENT_NOT_FOUND);
    const { states, events, receipts, ...payment } = found;
    return { payment: payment as IPayment, state: states[0], events, receipts };
  }

  private async sale(saleId: Types.ObjectId | undefined, session: ClientSession): Promise<IReceiptSale | null> {
    if (!saleId) return null;
    const organizationId = requestContext.getOrganizationId();
    const one = (from: string, match: Record<string, unknown>, as: string) => ({ $lookup: { from, let: { unit: "$unitId", estate: "$estateId" }, pipeline: [{ $match: { organizationId, ...match } }, { $limit: 1 }], as } });
    const [found] = await Sale.aggregate<ISale & { units: { label: string }[]; estates: { name: string }[]; accounts: { balanceMinor: number }[] }>([
      { $match: { _id: saleId } },
      one(Unit.collection.name, { $expr: { $eq: ["$_id", "$$unit"] } }, "units"),
      one(Estate.collection.name, { $expr: { $eq: ["$_id", "$$estate"] } }, "estates"),
      one(SaleAccount.collection.name, { saleId }, "accounts"),
    ]).session(session);
    if (!found?.accounts[0]) throw new Error("Ledger invariant broken: a sale has no SaleAccount.");
    const { _id, isActive, cancelledAt, units, estates, accounts } = found;
    return { _id, isActive, cancelledAt, unitLabel: units[0]?.label ?? "", estateName: estates[0]?.name ?? "", balanceMinor: accounts[0].balanceMinor };
  }

  private toPublic(receipt: IIssuedReceipt, state: IPaymentState, newer: Pick<IIssuedReceipt, "number"> | undefined, party: Names, buyer: Pick<IBuyer, "name" | "removedAt"> | undefined, madeBy: string): IPublicIssuedReceipt {
    return {
      id: String(receipt._id),
      paymentId: String(receipt.paymentId),
      buyer: buyerRef(receipt.buyerId, buyer),
      number: receipt.number,
      standing: standingOf(receipt, state, newer),
      replacedBy: newer?.number,
      reason: receipt.reason,
      createdAt: receipt.createdAt,
      madeBy,
      paper: LAYOUTS[receipt.layout].paper(receipt, namesOn(party)),
    };
  }

  // Newest first in, newest first out: each with the same buyer's next one.
  private async show(receipts: IIssuedReceipt[], all: IIssuedReceipt[], state: IPaymentState): Promise<{ shown: IPublicIssuedReceipt[]; parties: Pick<IIssuedReceiptParty, "receiptId" | "buyerName" | "anonymisedAt">[]; buyers: (PaperBuyer & Pick<IBuyer, "isDeleted" | "removedAt">)[] }> {
    if (!receipts.length) return { shown: [], parties: [], buyers: [] };
    const [parties, buyers, makers] = await Promise.all([
      IssuedReceiptParty.find({ receiptId: { $in: receipts.map((receipt) => receipt._id) } }).lean(),
      Buyer.find({ _id: { $in: receipts.map((receipt) => receipt.buyerId) } }).setOptions({ withDeleted: true }).select("name phoneE164 optedOut locationType timezone countryCode isDeleted removedAt").lean(),
      User.find({ _id: { $in: receipts.map((receipt) => receipt.madeByUserId) } }).select("firstName lastName").lean(),
    ]);
    const shown = receipts.map((receipt) => {
      const newer = all.filter((other) => same(other.buyerId, receipt.buyerId) && other.version > receipt.version).pop();
      const party = parties.find((row) => same(row.receiptId, receipt._id));
      if (!party) throw new Error("A receipt has no names.");
      return this.toPublic(receipt, state, newer, party, buyers.find((row) => same(row._id, receipt.buyerId)), fullName(makers.find((row) => same(row._id, receipt.madeByUserId))));
    });
    return { shown, parties, buyers };
  }

  // Which of these buyers are this person's (null: every one).
  private async theirs(user: IUser, buyerIds: Types.ObjectId[]) {
    if (user.role === Role.OwnerAdmin) return null;
    const rows = buyerIds.length ? await Buyer.find({ _id: { $in: buyerIds }, assignedUserId: user._id }).setOptions({ withRemoved: true }).select("name").lean() : [];
    return new Set(rows.map((row) => String(row._id)));
  }

  public async forPayment(user: IUser, organization: IOrganization, paymentId: string): Promise<IPaymentReceipts> {
    const { payment, state, receipts } = await this.book(paymentId);
    const current = state.currentBuyerId;
    const theirs = await this.theirs(user, [...receipts.map((receipt) => receipt.buyerId), ...(current ? [current] : [])]);
    const may = (buyerId: Types.ObjectId) => !theirs || theirs.has(String(buyerId));
    const seen = receipts.filter((receipt) => may(receipt.buyerId));
    const isTheirs = current ? may(current) : !theirs || same(payment.createdBy, user._id);
    // What isn't theirs to see looks the same as what doesn't exist.
    if (!isTheirs && !seen.length) throw new AppError(404, PAYMENT_NOT_FOUND);
    const [{ shown, parties, buyers }, buyer, toTell] = await Promise.all([
      this.show(seen, receipts, state),
      current && isTheirs ? Buyer.findById(current).setOptions({ withDeleted: true }).select("name removedAt").lean() : null,
      // Read only when one of them is no longer true.
      seen.some((receipt) => !isStillTrue(receipt, state)) ? receiptsToTell.forPayment(user, payment._id) : [],
    ]);
    const refused = whyNoReceipt(state);
    const why = !isTheirs ? "This payment is no longer on this buyer's account, so no new receipt can be made here." : buyer?.removedAt ? "This buyer's personal details were removed, so no new receipt can be made for them." : refused ? NO_RECEIPT_WORDS[refused] : undefined;
    const latest = current && receipts.find((receipt) => same(receipt.buyerId, current));
    const stands = !why && latest && isStillTrue(latest, state) ? latest : undefined;
    const nameOnIt = parties.find((party) => same(party.receiptId, stands?._id));
    return {
      canMake: !why,
      why,
      canNamePlot: Boolean(stands && !stands.matchedSaleId && state.currentSaleId),
      canCorrectName: Boolean(user.role === Role.OwnerAdmin && buyer && !buyer.removedAt && nameOnIt && !nameOnIt.anonymisedAt && nameOnIt.buyerName !== buyer.name),
      buyer: buyer ? buyerRef(buyer._id, buyer) : undefined,
      receipts: shown.map((receipt): IListedReceipt => {
        const needsTelling = toTell.some(({ id }) => id === receipt.id);
        const holder = buyers.find((row) => same(row._id, receipt.buyer.id));
        const purpose = needsTelling ? PaperPurpose.ReceiptNotValid : receipt.standing === ReceiptStanding.Valid ? PaperPurpose.PaymentReceipt : undefined;
        return { ...receipt, needsTelling, ...(purpose && holder && !holder.isDeleted && !holder.removedAt && { message: paperMessage(purpose, receipt.paper, holder, user, organization) }) };
      }),
    };
  }

  /**
   * The receipt a message to this buyer carries (17 §A6). `isOpening`: it is
   * about to go out, so it must say what is true now. Once it has gone, it
   * went, whatever happened to the payment since.
   */
  public async forMessage(buyerId: Types.ObjectId, purpose: PaperPurpose, receiptId: string, isOpening: boolean, session: ClientSession) {
    const receipt = await IssuedReceipt.findOne({ _id: receiptId, buyerId }).session(session).lean<IIssuedReceipt>();
    if (!receipt) throw new AppError(404, RECEIPT_NOT_FOUND);
    if (!isOpening) return receipt;
    const { state, receipts } = await this.book(String(receipt.paymentId), session);
    const newer = receipts.find((other) => same(other.buyerId, buyerId) && other.version > receipt.version);
    const standing = standingOf(receipt, state, newer);
    if (purpose === PaperPurpose.PaymentReceipt && standing === ReceiptStanding.NotValid) throw refuse("This receipt is no longer true, so it can't be shared. Open the payment again.");
    if (purpose === PaperPurpose.PaymentReceipt && standing === ReceiptStanding.Replaced) throw refuse(`Receipt ${newer!.number} has taken the place of this one. Share that one.`);
    if (purpose === PaperPurpose.ReceiptNotValid && standing !== ReceiptStanding.NotValid) throw refuse("This receipt is still true, so there is nothing to tell the buyer.");
    return receipt;
  }

  /** "I've told them", some other way: who and when, on the buyer's timeline. */
  public async told(user: IUser, receiptId: string) {
    const receipt = await this.visible(user, receiptId);
    // Nothing to tell, or told a moment ago by somebody else: done already.
    if (!(await receiptsToTell.forPayment(user, receipt.paymentId)).some(({ id }) => id === receiptId)) return;
    await transactionUtil.run(async (session) => {
      await timelineService.recordSystem([{ buyerId: receipt.buyerId, eventType: SystemEventType.ToldReceiptInvalid, issuedReceiptId: receipt._id }], session);
      await auditEventService.record(
        { action: AuditAction.IssuedReceiptTold, entity: AuditEntity.IssuedReceipt, entityId: receipt._id, details: { paymentId: String(receipt.paymentId), buyerId: String(receipt.buyerId), number: receipt.number } },
        session
      );
    });
  }

  // The reason a new one is made, or null: the one there is still stands.
  private reasonFor(user: IUser, asked: IMakeReceiptBody["reason"], latest: IIssuedReceipt | undefined, state: IPaymentState) {
    if (!latest) return ReceiptReason.First;
    if (!isStillTrue(latest, state)) return ReceiptReason.Corrected;
    if (asked === ReceiptReason.NamesPlot) return !latest.matchedSaleId && state.currentSaleId ? ReceiptReason.NamesPlot : null;
    if (asked !== ReceiptReason.NameCorrected) return null;
    if (user.role !== Role.OwnerAdmin) throw new AppError(403, "Only an Owner/Admin can put the name right on a receipt.");
    return ReceiptReason.NameCorrected;
  }

  /**
   * The receipt for this payment: a new one, or the one there is when it is
   * still true. Two people asking at once get the same receipt, and a number
   * already used is drawn again: either way the second insert is refused by
   * the database, and the next try reads afresh.
   */
  public async make(user: IUser, organization: IOrganization, paymentId: string, asked?: IMakeReceiptBody["reason"]): Promise<IPublicIssuedReceipt> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await transactionUtil.run((session) => this.makeOne(user, organization, paymentId, asked, session));
      } catch (error) {
        if (!isDuplicateKeyError(error) || attempt === ISSUED_RECEIPT.attempts) throw error;
      }
    }
  }

  private async makeOne(user: IUser, organization: IOrganization, paymentId: string, asked: IMakeReceiptBody["reason"], session: ClientSession) {
    const { payment, state, events, receipts } = await this.book(paymentId, session);
    const buyer = state.currentBuyerId ? await Buyer.findById(state.currentBuyerId).select("name assignedUserId").session(session).lean() : null;
    const isTheirs = buyer ? buyerService.canSee(user, buyer) : user.role === Role.OwnerAdmin || (!state.currentBuyerId && same(payment.createdBy, user._id));
    if (!isTheirs) throw new AppError(404, PAYMENT_NOT_FOUND);
    const refused = whyNoReceipt(state);
    if (refused) throw refuse(NO_RECEIPT_WORDS[refused]);
    if (!buyer) throw new AppError(404, PAYMENT_NOT_FOUND);

    const latest = receipts.find((receipt) => same(receipt.buyerId, buyer._id));
    let reason = this.reasonFor(user, asked, latest, state);
    const before = latest && (!reason || reason === ReceiptReason.NameCorrected) ? await IssuedReceiptParty.findOne({ receiptId: latest._id }).session(session).lean() : null;
    // The same name again is the same receipt.
    if (reason === ReceiptReason.NameCorrected && before?.buyerName === buyer.name) reason = null;
    if (latest && !reason) {
      const maker = await User.findById(latest.madeByUserId).select("firstName lastName").session(session).lean();
      return this.toPublic(latest, state, undefined, before!, buyer, fullName(maker));
    }

    const confirmation = events.find((event) => same(event._id, state.currentVerificationEventId));
    const sale = await this.sale(state.currentSaleId, session);
    const confirmer = confirmation?.actorUserId ? await User.findById(confirmation.actorUserId).select("firstName lastName").session(session).lean() : null;
    const now = new Date();
    const [receipt] = await IssuedReceipt.create(
      [
        {
          paymentId: payment._id, buyerId: buyer._id, saleId: sale?._id, matchedSaleId: state.currentSaleId,
          number: receiptNumber.draw(), version: (receipts[0]?.version ?? 0) + 1, reason: reason!,
          ...(latest && { replacesReceiptId: latest._id, replacesNumber: latest.number }),
          reversedMinor: state.reversedMinor, refundedMinor: state.refundedMinor,
          facts: receiptFacts({ payment, state, events, buyer, sale, organization, now }),
          layout: ISSUED_RECEIPT.layout, madeByUserId: user._id,
        },
      ],
      { session }
    );
    const [party] = await IssuedReceiptParty.create([{ receiptId: receipt._id, buyerId: buyer._id, buyerName: buyer.name, confirmedByName: fullName(confirmer) || undefined }], { session });
    await auditEventService.record(
      {
        action: AuditAction.IssuedReceiptMade, entity: AuditEntity.IssuedReceipt, entityId: receipt._id,
        details: { paymentId: String(payment._id), buyerId: String(buyer._id), number: receipt.number, version: receipt.version, reason: receipt.reason, amountMinor: receipt.facts.amountMinor, currency: receipt.facts.currency, ...(latest && { replaces: latest.number }) },
      },
      session
    );
    return this.toPublic(receipt.toObject(), state, undefined, party, buyer, fullName(user));
  }

  // One receipt this person may open, by its own buyer.
  private async visible(user: IUser, receiptId: string) {
    const receipt = await IssuedReceipt.findById(receiptId).lean<IIssuedReceipt>();
    const theirs = receipt && (await this.theirs(user, [receipt.buyerId]));
    if (!receipt || (theirs && !theirs.has(String(receipt.buyerId)))) throw new AppError(404, RECEIPT_NOT_FOUND);
    return receipt;
  }

  // For the header's search: the one receipt with this number, if this
  // person may open it. One round trip, by the number's own index.
  public async byNumber(user: IUser, number: string): Promise<IFoundReceipt[]> {
    const organizationId = requestContext.getOrganizationId();
    const about = (from: string, on: string, as: string) => ({ $lookup: { from, let: { id: `$${on}` }, pipeline: [{ $match: { organizationId, $expr: { $eq: [on === "buyerId" ? "$_id" : "$paymentId", "$$id"] } } }], as } });
    const [found] = await IssuedReceipt.aggregate<IIssuedReceipt & { buyers: IBuyer[]; states: IPaymentState[]; versions: IIssuedReceipt[] }>([
      { $match: { number } },
      about(Buyer.collection.name, "buyerId", "buyers"),
      about(PaymentState.collection.name, "paymentId", "states"),
      about(IssuedReceipt.collection.name, "paymentId", "versions"),
    ]);
    const buyer = found?.buyers[0];
    if (!buyer || !found.states[0] || !buyerService.canSee(user, buyer) || (buyer.isDeleted && user.role !== Role.OwnerAdmin)) return [];
    const newer = found.versions.find((other) => same(other.buyerId, found.buyerId) && other.version > found.version);
    return [{ id: String(found._id), number, paymentId: String(found.paymentId), buyer: buyerRef(buyer._id, buyer), amountMinor: found.facts.amountMinor, currency: found.facts.currency, standing: standingOf(found, found.states[0], newer) }];
  }

  public async get(user: IUser, receiptId: string) {
    const receipt = await this.visible(user, receiptId);
    const { state, receipts } = await this.book(String(receipt.paymentId));
    return (await this.show([receipt], receipts, state)).shown[0];
  }

  // Made again from the record each time, and the same each time (17 §A6).
  public async file(user: IUser, receiptId: string) {
    const receipt = await this.visible(user, receiptId);
    const party = await IssuedReceiptParty.findOne({ receiptId: receipt._id }).lean();
    if (!party) throw new Error("A receipt has no names.");
    // The logo it was made with, not today's (correction 7).
    const { logoFileId } = receipt.facts.company;
    const logo = logoFileId ? await companyLogoService.read(logoFileId) : null;
    return { number: receipt.number, bytes: await paperService.draw({ kind: PaperKind.Receipt, layout: receipt.layout, paper: LAYOUTS[receipt.layout].paper(receipt, namesOn(party)), logo, at: receipt.createdAt }) };
  }
}

export const issuedReceiptService = new IssuedReceiptService();
