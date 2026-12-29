import { Types } from "mongoose";
import { Buyer } from "../buyer/entity";
import { buyerRef } from "../buyer/ref";
import { buyerService } from "../buyer/service";
import { Sale } from "../sale/entity";
import { Unit } from "../unit/entity";
import { Payment } from "../payment/entity";
import { paymentService } from "../payment/service";
import { PaymentParty } from "../paymentParty/entity";
import { PaymentState } from "../paymentState/entity";
import { IPaymentState } from "../paymentState/interface";
import { IUser } from "../user/interface";
import { Permission } from "../user/enum";
import { userService } from "../user/service";
import { receiptNumber } from "../issuedReceipt/number";
import { issuedReceiptService } from "../issuedReceipt/service";
import { moneyUtil } from "../utils/money";
import { utils } from "../utils";
import { SEARCH_LIMIT_PER_KIND } from "./constants";
import { ISearchBuyer, ISearchPayment, ISearchResults, ISearchSale } from "./interface";

// How many matches of each source are looked at before scoping and the
// five-per-kind cut. Plenty for a pilot organisation; a rep whose matches
// are all beyond it sees fewer results, never someone else's.
const CANDIDATES = 200;

// An amount as people type it: "250000", "250,000.50", "₦250,000", "NGN 250000".
const AMOUNT = /^(?:[A-Za-z]{3}|[^\w\s])?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/;

const idsOf = (rows: { _id: Types.ObjectId }[]) => rows.map((row) => row._id);

// The header's search (UI-M F). Each kind is scoped exactly as its own list:
// buyers and sales to a rep's assigned buyers; payments only with a payment
// permission, then to a rep's buyers or the unmatched payments they
// recorded; receipts to a rep's buyers, as the receipt's own page does. The
// tenant plugin keeps every query inside the organisation.
class SearchService {
  public async search(user: IUser, q: string, country: string, currency: string): Promise<ISearchResults> {
    const repBuyers = await paymentService.repBuyerIds(user);
    const [buyers, sales, payments, receipts] = await Promise.all([
      this.buyers(user, q, country),
      this.sales(user, q, country, repBuyers),
      this.payments(user, q, currency, repBuyers),
      this.receipts(user, q),
    ]);
    return { buyers, sales, payments, ...receipts };
  }

  // A receipt we gave a buyer, by the number they read out (17 §A3). Asks the
  // database only for a number that can be one. Nine digits may be an amount
  // too, so the payments are looked for as well, and the note says "if".
  private async receipts(user: IUser, q: string): Promise<Pick<ISearchResults, "receipts" | "note">> {
    const number = receiptNumber.parse(q);
    if (number) return { receipts: await issuedReceiptService.byNumber(user, number) };
    const typed = receiptNumber.asTyped(q);
    return { receipts: [], ...(typed && { note: `If ${typed} is a receipt's number, one of its digits is wrong. Ask the buyer to read it again.` }) };
  }

  // The amount in minor units, or null when the text isn't an amount (or
  // has more decimals than the currency).
  public amountMinor(q: string, currency: string) {
    const match = AMOUNT.exec(q.trim());
    if (!match) return null;
    const exponent = moneyUtil.exponent(currency);
    const fraction = match[2] ?? "";
    if (fraction.length > exponent) return null;
    const minor = Number(match[1].replace(/,/g, "") + fraction.padEnd(exponent, "0"));
    return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
  }

  private async buyers(user: IUser, q: string, country: string): Promise<ISearchBuyer[]> {
    const rows = await Buyer.find({ ...buyerService.scopeFor(user), ...buyerService.searchFilter(q, country) })
      .sort({ updatedAt: -1, _id: -1 })
      .limit(SEARCH_LIMIT_PER_KIND)
      .select("name phoneE164 stage")
      .lean();
    return rows.map((row) => ({ id: String(row._id), name: row.name, phoneE164: row.phoneE164, stage: row.stage }));
  }

  private async sales(user: IUser, q: string, country: string, repBuyers: Types.ObjectId[] | null): Promise<ISearchSale[]> {
    const [units, buyers] = await Promise.all([
      Unit.find({ label: { $regex: `^${utils.escapeRegex(q.trim())}`, $options: "i" } }).limit(CANDIDATES).select("_id").lean(),
      Buyer.find({ ...buyerService.scopeFor(user), ...buyerService.searchFilter(q, country) }).limit(CANDIDATES).select("_id").lean(),
    ]);
    if (!units.length && !buyers.length) return [];
    const rows = await Sale.find({
      $or: [{ unitId: { $in: idsOf(units) } }, { buyerId: { $in: idsOf(buyers) } }],
      ...(repBuyers && { buyerId: { $in: repBuyers } }),
    })
      .sort({ isActive: -1, createdAt: -1, _id: -1 })
      .limit(SEARCH_LIMIT_PER_KIND)
      .select("buyerId unitId isActive")
      .lean();
    const [buyerNames, unitLabels] = await Promise.all([
      Buyer.find({ _id: { $in: rows.map((row) => row.buyerId) } }).setOptions({ withDeleted: true }).select("name removedAt").lean(),
      Unit.find({ _id: { $in: rows.map((row) => row.unitId) } }).setOptions({ withDeleted: true }).select("label").lean(),
    ]);
    const buyerOf = new Map(buyerNames.map((row) => [String(row._id), row]));
    const labelOf = new Map(unitLabels.map((row) => [String(row._id), row.label]));
    return rows.map((row) => ({
      id: String(row._id),
      unitLabel: labelOf.get(String(row.unitId)) ?? "",
      isActive: row.isActive,
      buyer: buyerRef(row.buyerId, buyerOf.get(String(row.buyerId))),
    }));
  }

  private async payments(user: IUser, q: string, currency: string, repBuyers: Types.ObjectId[] | null): Promise<ISearchPayment[]> {
    if (!userService.hasPermission(user, Permission.RecordPayments) && !userService.hasPermission(user, Permission.VerifyPayments)) return [];
    const text = utils.escapeRegex(q.trim());
    const amount = this.amountMinor(q, currency);
    const [byReference, byAmount, bySender] = await Promise.all([
      Payment.find({ reference: { $regex: text, $options: "i" } }).sort({ paidAt: -1 }).limit(CANDIDATES).select("_id").lean(),
      amount ? Payment.find({ amountMinor: amount }).sort({ paidAt: -1 }).limit(CANDIDATES).select("_id").lean() : [],
      PaymentParty.find({ senderName: { $regex: `(^|\\s)${text}`, $options: "i" } }).limit(CANDIDATES).select("paymentId").lean(),
    ]);
    const candidates = [...idsOf(byReference), ...idsOf(byAmount), ...bySender.map((row) => row.paymentId)];
    if (!candidates.length) return [];
    // A rep: their buyers' payments, or unmatched ones (narrowed to what they
    // recorded below, as the payment page does).
    const states = await PaymentState.find({
      paymentId: { $in: candidates },
      ...(repBuyers && { $or: [{ currentBuyerId: { $in: repBuyers } }, { currentBuyerId: null }] }),
    }).lean<IPaymentState[]>();
    const stateOf = new Map(states.map((state) => [String(state.paymentId), state]));
    const rows = await Payment.find({
      _id: { $in: states.map((state) => state.paymentId) },
      ...(repBuyers && { $or: [{ _id: { $in: states.filter((state) => state.currentBuyerId).map((state) => state.paymentId) } }, { createdBy: user._id }] }),
    })
      .sort({ paidAt: -1, _id: -1 })
      .limit(SEARCH_LIMIT_PER_KIND)
      .select("amountMinor currency paidAt reference")
      .lean();
    const parties = await PaymentParty.find({ paymentId: { $in: idsOf(rows) } }).select("paymentId senderName").lean();
    const senderOf = new Map(parties.map((party) => [String(party.paymentId), party.senderName]));
    return rows.map((row) => ({
      id: String(row._id),
      amountMinor: row.amountMinor,
      currency: row.currency,
      paidAt: row.paidAt,
      reference: row.reference,
      senderName: senderOf.get(String(row._id)),
      status: paymentService.status(stateOf.get(String(row._id))!),
    }));
  }
}

export const searchService = new SearchService();
