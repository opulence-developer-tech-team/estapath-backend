import { Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { IBuyer } from "../buyer/interface";
import { PaymentEvent } from "../paymentEvent/entity";
import { PaymentEventType } from "../paymentEvent/enum";
import { PaymentState } from "../paymentState/entity";
import { IPaymentState } from "../paymentState/interface";
import { TimelineEvent } from "../timeline/entity";
import { PaperPurpose, SystemEventType } from "../timeline/enum";
import { IConversationMessage, ISystemEvent } from "../timeline/interface";
import { Role } from "../user/enum";
import { IUser } from "../user/interface";
import { requestContext } from "../utils/requestContext";
import { ISSUED_RECEIPT } from "./constants";
import { IssuedReceipt } from "./entity";
import { whyNoReceipt } from "./facts";
import { IIssuedReceipt, IReceiptToTell } from "./interface";
import { IStatementReceipt } from "../buyerStatement/interface";
import { isStillTrue } from "./truth";

const DAY_MS = 86_400_000;
const same = (a?: unknown, b?: unknown) => String(a ?? "") === String(b ?? "");

type Said = Pick<IConversationMessage, "_id"> & Partial<Pick<IConversationMessage, "purpose">> & Partial<Pick<ISystemEvent, "eventType">>;
type Row = IIssuedReceipt & { states: IPaymentState[]; said: Said[]; notSent: { relatedEntityId: Types.ObjectId }[]; buyers: Pick<IBuyer, "name" | "assignedUserId" | "isDeleted" | "removedAt">[] };
// Shared, and not marked "not sent" since.
const wasSent = (row: Row, purpose: PaperPurpose) => row.said.some((event) => event.purpose === purpose && !row.notSent.some((correction) => same(correction.relatedEntityId, event._id)));

export interface IToTell extends IReceiptToTell {
  buyerId: string;
  assignedUserId?: Types.ObjectId;
}

/**
 * Who holds a receipt of ours that is no longer true, and hasn't been told
 * (17 §A2). Worked out each time from the payment and the buyer's timeline,
 * never kept: a message later marked "not sent" counts for nothing, so the
 * warning comes back by itself.
 */
class ReceiptsToTell {
  // One round trip, however many receipts: each with its payment's state, the
  // messages and lines about it, those marked not sent, and its buyer.
  private async rows(match: Record<string, unknown>) {
    const organizationId = requestContext.getOrganizationId();
    const events = TimelineEvent.collection.name;
    return IssuedReceipt.aggregate<Row>([
      { $match: match },
      { $lookup: { from: PaymentState.collection.name, localField: "paymentId", foreignField: "paymentId", pipeline: [{ $match: { organizationId } }], as: "states" } },
      { $lookup: { from: events, localField: "_id", foreignField: "issuedReceiptId", pipeline: [{ $match: { organizationId } }, { $project: { purpose: 1, eventType: 1 } }], as: "said" } },
      { $lookup: { from: events, localField: "said._id", foreignField: "relatedEntityId", pipeline: [{ $match: { organizationId, eventType: SystemEventType.MessageMarkedNotSent } }, { $project: { relatedEntityId: 1 } }], as: "notSent" } },
      { $lookup: { from: Buyer.collection.name, localField: "buyerId", foreignField: "_id", pipeline: [{ $match: { organizationId } }, { $project: { name: 1, assignedUserId: 1, isDeleted: 1, removedAt: 1 } }], as: "buyers" } },
    ]);
  }

  private async find(match: Record<string, unknown>): Promise<IToTell[]> {
    const rows = await this.rows(match);
    return rows.flatMap((row): IToTell[] => {
      const [state] = row.states;
      const [buyer] = row.buyers;
      if (!state || !buyer || buyer.isDeleted || buyer.removedAt || isStillTrue(row, state) || !wasSent(row, PaperPurpose.PaymentReceipt)) return [];
      const newer = rows.filter((other) => same(other.paymentId, row.paymentId) && same(other.buyerId, row.buyerId) && other.version > row.version);
      const isTold = wasSent(row, PaperPurpose.ReceiptNotValid) || row.said.some((event) => event.eventType === SystemEventType.ToldReceiptInvalid) || newer.some((other) => wasSent(other, PaperPurpose.PaymentReceipt));
      if (isTold) return [];
      return [
        {
          id: String(row._id),
          paymentId: String(row.paymentId),
          number: row.number,
          buyer: { id: String(row.buyerId), name: buyer.name },
          // Money of theirs is still there: a new receipt can take its place.
          canReplace: same(state.currentBuyerId, row.buyerId) && !whyNoReceipt(state),
          buyerId: String(row.buyerId),
          assignedUserId: buyer.assignedUserId,
        },
      ];
    });
  }

  /** Every receipt made for this buyer, for their statement (correction 6). */
  public async heldBy(buyerId: Types.ObjectId): Promise<IStatementReceipt[]> {
    const rows = await this.rows({ buyerId });
    const stands = (row: Row) => Boolean(row.states[0]) && isStillTrue(row, row.states[0]);
    return rows.map((row) => ({
      paymentId: String(row.paymentId),
      number: row.number,
      paidOn: row.facts.paidOn,
      isStillTrue: stands(row),
      isReplaced: rows.some((other) => same(other.paymentId, row.paymentId) && other.version > row.version && stands(other)),
      wasShared: wasSent(row, PaperPurpose.PaymentReceipt),
    }));
  }

  public toPublic({ id, paymentId, number, buyer, canReplace }: IToTell): IReceiptToTell {
    return { id, paymentId, number, buyer, canReplace };
  }

  /** On one payment: a rep sees only their own buyers'. */
  public async forPayment(user: IUser, paymentId: Types.ObjectId) {
    const found = await this.find({ paymentId });
    return found.filter((row) => user.role === Role.OwnerAdmin || same(row.assignedUserId, user._id)).map(this.toPublic);
  }

  /** On one buyer, whom the caller has already checked this person may see. */
  public async forBuyer(buyerId: Types.ObjectId) {
    return (await this.find({ buyerId })).map(this.toPublic);
  }

  /**
   * In the whole company, after the corrections of the last 60 days, for
   * Today. The first read finds those corrections, which are few; the second
   * runs only when there are some.
   */
  public async lately(now: Date) {
    const { Matched, VerificationRejected, Reversed, Refunded } = PaymentEventType;
    const corrections = await PaymentEvent.find({
      type: { $in: [Matched, VerificationRejected, Reversed, Refunded] },
      createdAt: { $gte: new Date(now.getTime() - ISSUED_RECEIPT.tellDays * DAY_MS) },
      // A first match, or the first answer to a payment, corrects nothing.
      $or: [{ type: { $in: [Reversed, Refunded] } }, { supersedesEventId: { $exists: true } }],
    })
      .select("paymentId")
      .lean();
    const paymentIds = [...new Set(corrections.map((event) => String(event.paymentId)))].map((id) => new Types.ObjectId(id));
    return paymentIds.length ? this.find({ paymentId: { $in: paymentIds } }) : [];
  }
}

export const receiptsToTell = new ReceiptsToTell();
