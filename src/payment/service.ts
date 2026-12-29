import { Types } from "mongoose";
import { Payment } from "./entity";
import { IPayment, IPaymentDetail, IPublicPayment, IPublicPaymentEvent } from "./interface";
import { PaymentList, PaymentStatus } from "./enum";
import { PAYMENT_LIST_LIMIT } from "./constants";
import { PaymentState } from "../paymentState/entity";
import { IPaymentState } from "../paymentState/interface";
import { VerificationStatus } from "../paymentState/enum";
import { PaymentParty } from "../paymentParty/entity";
import { PaymentEvent } from "../paymentEvent/entity";
import { PaymentEventType } from "../paymentEvent/enum";
import { IPaymentEvent } from "../paymentEvent/interface";
import { LedgerEntry } from "../ledgerEntry/entity";
import { StoredFile } from "../storedFile/entity";
import { storedFileService } from "../storedFile/service";
import { Buyer } from "../buyer/entity";
import { buyerRef } from "../buyer/ref";
import { Sale } from "../sale/entity";
import { Unit } from "../unit/entity";
import { User } from "../user/entity";
import { ImportBatch } from "../importBatch/entity";
import { IUser } from "../user/interface";
import { receiptsToTell } from "../issuedReceipt/telling";
import { Permission, Role } from "../user/enum";
import { userService } from "../user/service";
import { AppError } from "../utils/error";
import { visiblePaymentIds } from "./visible";

const PAYMENT_NOT_FOUND = "Payment not found.";
const ids = (values: (Types.ObjectId | undefined)[]) => [...new Set(values.filter(Boolean).map(String))].map((value) => new Types.ObjectId(value));
const byId = <T extends { _id: Types.ObjectId }>(rows: T[]) => new Map(rows.map((row) => [String(row._id), row]));

/**
 * What the payment screens read (P4-S3): a payment's figures and status
 * from PaymentState, its sender, receipt, possible duplicates and history.
 * Owner/Admins see every payment; a sales rep sees the payments of the
 * buyers assigned to them, and the unmatched ones they recorded. Anything
 * else answers 404.
 */
class PaymentService {
  public status(state: Pick<IPaymentState, "verificationStatus" | "amountMinor" | "reversedMinor" | "refundedMinor">): PaymentStatus {
    if (state.verificationStatus === VerificationStatus.PendingVerification) return PaymentStatus.PendingVerification;
    if (state.verificationStatus === VerificationStatus.Rejected) return PaymentStatus.Rejected;
    if (state.reversedMinor + state.refundedMinor >= state.amountMinor) return state.reversedMinor > 0 ? PaymentStatus.Reversed : PaymentStatus.Refunded;
    if (state.reversedMinor > 0) return PaymentStatus.PartReversed;
    if (state.refundedMinor > 0) return PaymentStatus.PartRefunded;
    return PaymentStatus.Confirmed;
  }

  // The buyers a rep acts for (null: everyone, for an Owner/Admin).
  public async repBuyerIds(user: IUser) {
    if (user.role === Role.OwnerAdmin) return null;
    const buyers = await Buyer.find({ assignedUserId: user._id }).setOptions({ withRemoved: true }).select("_id").lean();
    return buyers.map((buyer) => buyer._id);
  }

  private async canSee(user: IUser, payment: IPayment, state: IPaymentState) {
    if (user.role === Role.OwnerAdmin) return true;
    if (!state.currentBuyerId) return String(payment.createdBy) === String(user._id);
    return Boolean(await Buyer.exists({ _id: state.currentBuyerId, assignedUserId: user._id }).setOptions({ withRemoved: true }));
  }

  // The payments as the screens show them, in the order given, and (for the
  // detail screen) their history. Part B (11 December): every name, sale and
  // unit for both is read once, the independent reads side by side, so the
  // detail answers in 3 steps instead of 8.
  public async load(payments: IPayment[], known: { states?: IPaymentState[]; events?: IPaymentEvent[] } = {}, viewer?: IUser): Promise<IPublicPayment[]> {
    return (await this.lookUp(payments, known, viewer)).payments;
  }

  // `viewer`: whose screen it is. A possible duplicate they may not open keeps
  // its amount and day, which they typed themselves, and nothing more.
  private async lookUp(payments: IPayment[], known: { states?: IPaymentState[]; events?: IPaymentEvent[] }, viewer?: IUser) {
    const events = known.events ?? [];
    if (!payments.length) return { payments: [] as IPublicPayment[], events: [] as IPublicPaymentEvent[] };
    const paymentIds = payments.map((payment) => payment._id);
    const states = known.states ?? (await PaymentState.find({ paymentId: { $in: paymentIds } }).lean<IPaymentState[]>());
    // The import each imported payment came from (09 §12): read only when there is one.
    // A list with nothing to look up isn't read at all (A3: no $in: []).
    const importIds = ids(payments.map((payment) => payment.importBatchId));
    const fileIds = ids(payments.map((payment) => payment.receiptFileId));
    const duplicateIds = ids(payments.flatMap((payment) => payment.possibleDuplicateOfIds));
    const buyerIds = ids([...states.map((state) => state.currentBuyerId), ...events.map((event) => event.buyerId)]);
    const saleIds = ids([...states.map((state) => state.currentSaleId), ...events.map((event) => event.saleId)]);
    const [parties, files, duplicates, buyers, sales, users, imports, openable] = await Promise.all([
      PaymentParty.find({ paymentId: { $in: paymentIds } }).lean(),
      fileIds.length ? StoredFile.find({ _id: { $in: fileIds } }).lean() : Promise.resolve([]),
      duplicateIds.length ? Payment.find({ _id: { $in: duplicateIds } }).select("amountMinor paidAt reference").lean() : Promise.resolve([]),
      buyerIds.length ? Buyer.find({ _id: { $in: buyerIds } }).setOptions({ withDeleted: true }).select("name assignedUserId isDeleted removedAt").lean() : Promise.resolve([]),
      saleIds.length ? Sale.find({ _id: { $in: saleIds } }).select("unitId isActive").lean() : Promise.resolve([]),
      User.find({ _id: { $in: ids([...payments.map((payment) => payment.createdBy), ...events.map((event) => event.actorUserId)]) } }).select("firstName lastName").lean(),
      importIds.length ? ImportBatch.find({ _id: { $in: importIds } }).select("code").lean() : Promise.resolve([]),
      viewer ? visiblePaymentIds(viewer, duplicateIds) : Promise.resolve(null),
    ]);
    const unitIds = ids(sales.map((sale) => sale.unitId));
    const units = unitIds.length ? await Unit.find({ _id: { $in: unitIds } }).setOptions({ withDeleted: true }).select("label").lean() : [];
    const stateOf = new Map(states.map((state) => [String(state.paymentId), state]));
    const partyOf = new Map(parties.map((party) => [String(party.paymentId), party]));
    const fileById = byId(files);
    const duplicateById = byId(duplicates);
    const buyerById = byId(buyers);
    const saleById = byId(sales);
    const unitById = byId(units);
    const userById = byId(users);
    const importById = byId(imports);

    const publicPayments = payments.map((payment): IPublicPayment => {
      const state = stateOf.get(String(payment._id));
      if (!state) throw new Error("Ledger invariant broken: a payment has no PaymentState.");
      const party = partyOf.get(String(payment._id));
      const file = payment.receiptFileId ? fileById.get(String(payment.receiptFileId)) : undefined;
      const buyer = state.currentBuyerId ? buyerById.get(String(state.currentBuyerId)) : undefined;
      const sale = state.currentSaleId ? saleById.get(String(state.currentSaleId)) : undefined;
      const recorder = userById.get(String(payment.createdBy));
      const confirmed = state.verificationStatus === VerificationStatus.Confirmed;
      return {
        id: String(payment._id),
        amountMinor: payment.amountMinor,
        currency: payment.currency,
        paidAt: payment.paidAt,
        method: payment.method,
        reference: payment.reference,
        source: payment.source,
        importCode: payment.importBatchId ? importById.get(String(payment.importBatchId))?.code : undefined,
        createdAt: payment.createdAt,
        recordedBy: { id: String(payment.createdBy), name: recorder ? `${recorder.firstName} ${recorder.lastName}` : "" },
        sender: { name: party?.senderName, bank: party?.senderBank, accountLast4: party?.senderAccountLast4, isAnonymised: Boolean(party?.anonymisedAt) },
        verificationStatus: state.verificationStatus,
        status: this.status(state),
        currentVerificationEventId: state.currentVerificationEventId ? String(state.currentVerificationEventId) : undefined,
        currentMatchEventId: state.currentMatchEventId ? String(state.currentMatchEventId) : undefined,
        isMatched: state.isMatched,
        buyer: buyer ? buyerRef(buyer._id, buyer) : undefined,
        sale: sale ? { id: String(sale._id), unitLabel: unitById.get(String(sale.unitId))?.label ?? "", isActive: sale.isActive } : undefined,
        appliedMinor: state.appliedMinor,
        creditMinor: state.creditMinor,
        unappliedMinor: state.unappliedMinor,
        reversedMinor: state.reversedMinor,
        refundedMinor: state.refundedMinor,
        refundableMinor: confirmed ? state.unappliedMinor + state.creditMinor : 0,
        remainingMinor: confirmed ? state.amountMinor - state.reversedMinor - state.refundedMinor : 0,
        receipt: file && !storedFileService.isRemoved(file) ? storedFileService.toPublic(file) : undefined,
        possibleDuplicates: payment.possibleDuplicateOfIds
          .map((id) => duplicateById.get(String(id)))
          .filter((row) => row !== undefined)
          .map((row) => ({
            amountMinor: row.amountMinor,
            paidAt: row.paidAt,
            ...((!openable || openable.has(String(row._id))) && { id: String(row._id), reference: row.reference }),
          })),
      };
    });

    // The history follows the same rule as the buyer it names: a rep reads a
    // past match only while that buyer is theirs. What was typed while the
    // payment was another buyer's is hidden with it, and so is the reason it
    // moved: people write names there.
    const mayRead = (buyerId?: Types.ObjectId) => {
      if (!buyerId || !viewer || viewer.role === Role.OwnerAdmin) return true;
      const buyer = buyerById.get(String(buyerId));
      return Boolean(buyer && !buyer.isDeleted && buyer.assignedUserId && String(buyer.assignedUserId) === String(viewer._id));
    };
    let heldBy: Types.ObjectId | undefined;
    const publicEvents = events.map((event): IPublicPaymentEvent => {
      const from = heldBy;
      if (event.type === PaymentEventType.Matched) heldBy = event.buyerId;
      const isAnotherBuyer = !mayRead(event.buyerId);
      const reasonHidden = isAnotherBuyer || !mayRead(from) || !mayRead(heldBy);
      const actor = event.actorUserId ? userById.get(String(event.actorUserId)) : undefined;
      const buyer = event.buyerId && !isAnotherBuyer ? buyerById.get(String(event.buyerId)) : undefined;
      const sale = event.saleId && !isAnotherBuyer ? saleById.get(String(event.saleId)) : undefined;
      return {
        id: String(event._id),
        type: event.type,
        createdAt: event.createdAt,
        effectiveAt: event.effectiveAt,
        supersedesEventId: event.supersedesEventId ? String(event.supersedesEventId) : undefined,
        reason: reasonHidden ? undefined : event.reason,
        actorName: actor ? `${actor.firstName} ${actor.lastName}` : undefined,
        buyer: buyer ? buyerRef(buyer._id, buyer) : undefined,
        sale: sale ? { id: String(sale._id), unitLabel: unitById.get(String(sale.unitId))?.label ?? "" } : undefined,
        ...(isAnotherBuyer && { isAnotherBuyer }),
        amountMinor: event.amountMinor,
        refund: event.refund ? { method: event.refund.method, payoutReference: event.refund.payoutReference, paidOutAt: event.refund.paidOutAt } : undefined,
      };
    });
    return { payments: publicPayments, events: publicEvents };
  }

  public async detail(user: IUser, paymentId: Types.ObjectId | string): Promise<IPaymentDetail> {
    // The payment, its state and its history in one step (Part B).
    const id = Types.ObjectId.isValid(paymentId) ? new Types.ObjectId(String(paymentId)) : null;
    const [payment, state, events] = id
      ? await Promise.all([
          Payment.findById(id).lean<IPayment>(),
          PaymentState.findOne({ paymentId: id }).lean<IPaymentState>(),
          PaymentEvent.find({ paymentId: id }).sort({ sequence: 1 }).lean<IPaymentEvent[]>(),
        ])
      : [null, null, []];
    if (!payment || !state || !(await this.canSee(user, payment, state))) throw new AppError(404, PAYMENT_NOT_FOUND);
    // A receipt can only have stopped being true if the payment was corrected:
    // for every other payment nothing more is read.
    const { Reversed, Refunded } = PaymentEventType;
    const isCorrected = events.some((event) => event.supersedesEventId || event.type === Reversed || event.type === Refunded);
    const [loaded, toTell] = await Promise.all([this.lookUp([payment], { states: [state], events }, user), isCorrected ? receiptsToTell.forPayment(user, payment._id) : []]);
    return { payment: loaded.payments[0], events: loaded.events, receiptsToTell: toTell };
  }

  // The verification queue (oldest payment first) or the unmatched queue
  // (newest first).
  // `asked` missing: the list the payments page opens on, the verification
  // queue for whoever may verify, else the unmatched list (doc 10 §8: the
  // web server reads the page before it knows the user's permissions). Each
  // list still checks its own permission; the answer says which list it is.
  public async list(user: IUser, asked?: PaymentList) {
    const list = asked ?? (userService.hasPermission(user, Permission.VerifyPayments) ? PaymentList.Verification : PaymentList.Unmatched);
    const repBuyers = await this.repBuyerIds(user);
    let filter: Record<string, unknown>;
    let sort: Record<string, 1 | -1>;
    if (list === PaymentList.Verification) {
      if (!userService.hasPermission(user, Permission.VerifyPayments)) throw new AppError(403, "You don't have permission to verify payments.");
      filter = { verificationStatus: VerificationStatus.PendingVerification, isMatched: true, ...(repBuyers && { currentBuyerId: { $in: repBuyers } }) };
      sort = { paidAt: 1, _id: 1 };
    } else {
      if (!userService.hasPermission(user, Permission.RecordPayments)) throw new AppError(403, "You don't have permission to match payments.");
      filter = { isMatched: false, verificationStatus: { $ne: VerificationStatus.Rejected } };
      sort = { paidAt: -1, _id: -1 };
    }
    const [states, total] = await Promise.all([
      PaymentState.find(filter).sort(sort).limit(repBuyers && list === PaymentList.Unmatched ? PAYMENT_LIST_LIMIT * 4 : PAYMENT_LIST_LIMIT).lean<IPaymentState[]>(),
      PaymentState.countDocuments(filter),
    ]);
    let payments = await Payment.find({ _id: { $in: states.map((state) => state.paymentId) } }).lean<IPayment[]>();
    const order = new Map(states.map((state, index) => [String(state.paymentId), index]));
    payments.sort((a, b) => order.get(String(a._id))! - order.get(String(b._id))!);
    // A rep's unmatched queue: the payments they recorded.
    if (repBuyers && list === PaymentList.Unmatched) payments = payments.filter((payment) => String(payment.createdBy) === String(user._id)).slice(0, PAYMENT_LIST_LIMIT);
    return { list, payments: await this.load(payments, { states }, user), total: repBuyers && list === PaymentList.Unmatched ? payments.length : total };
  }

  // Every payment that has touched this sale (matched to it, or money on
  // it), newest first. The caller has checked the sale is visible; a payment
  // since moved to a buyer who isn't the rep's is no longer theirs to see.
  public async forSale(user: IUser, saleId: Types.ObjectId) {
    const [matched, booked] = await Promise.all([
      PaymentEvent.find({ saleId }).distinct("paymentId"),
      LedgerEntry.find({ saleId }).distinct("paymentId"),
    ]);
    const paymentIds = ids([...matched, ...booked]);
    const visible = await visiblePaymentIds(user, paymentIds);
    const payments = await Payment.find({ _id: { $in: paymentIds.filter((id) => visible.has(String(id))) } })
      .sort({ paidAt: -1, _id: -1 })
      .lean<IPayment[]>();
    return this.load(payments, {}, user);
  }
}

export const paymentService = new PaymentService();
