import { Types } from "mongoose";
import { Sale } from "./entity";
import { ISale, IPlanSnapshot } from "./interface";
import { InstalmentState, SaleStatus } from "./enum";
import { IPublicInstalment, IPublicSale, IPublicSaleFigures } from "./interface";
import { SaleAccount } from "../saleAccount/entity";
import { ISaleAccount, ISaleAccountInstalment } from "../saleAccount/interface";
import { Unit } from "../unit/entity";
import { houseLine } from "../unit/house";
import { Estate } from "../estate/entity";
import { Buyer } from "../buyer/entity";
import { buyerRef } from "../buyer/ref";
import { IBuyer } from "../buyer/interface";
import { buyerService } from "../buyer/service";
import { PaymentState } from "../paymentState/entity";
import { VerificationStatus } from "../paymentState/enum";
import { IUser } from "../user/interface";
import { AppError } from "../utils/error";
import { zonedTime } from "../utils/zonedTime";
import { paymentService } from "../payment/service";
import { ledgerHistory } from "../ledger/history";
import { HistoryView } from "../ledger/enum";

const SALE_NOT_FOUND = "Sale not found.";
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

// An instalment on a date: paid in full, part paid (not yet due), overdue
// (owed and due before today), or still to come.
// A cancelled sale takes no more money, so nothing on it is overdue.
const instalmentState = (row: ISaleAccountInstalment, today: string, isActive: boolean): InstalmentState => {
  const owed = row.amountDueMinor - row.paidMinor;
  if (owed <= 0) return InstalmentState.Paid;
  if (isActive && row.dueDate < today) return InstalmentState.Overdue;
  return row.paidMinor > 0 ? InstalmentState.PartPaid : InstalmentState.Upcoming;
};

const publicPlan = (plan: IPlanSnapshot) => ({
  paymentPlanId: plan.paymentPlanId ? String(plan.paymentPlanId) : undefined,
  name: plan.name,
  depositType: plan.depositType,
  depositMinor: plan.depositMinor,
  depositBasisPoints: plan.depositBasisPoints,
  instalmentCount: plan.instalmentCount,
  instalmentAmountRule: plan.instalmentAmountRule,
  instalmentAmountMinor: plan.instalmentAmountMinor,
  frequency: plan.frequency,
  firstDueDate: plan.firstDueDate,
});

/**
 * What the sale screens read (P4-S2): a sale with its schedule and figures
 * from the SaleAccount cache, each instalment's state on today's date in the
 * organisation's time zone. A sales rep sees only the sales of the buyers
 * assigned to them; any other sale answers 404.
 */
class SaleService {
  public today(timezone: string) {
    return zonedTime.calendarDate(new Date(), timezone);
  }

  public figures(account: ISaleAccount, isActive: boolean, today: string): { figures: IPublicSaleFigures; instalments: IPublicInstalment[]; status: SaleStatus } {
    const instalments = account.instalments.map((row) => ({
      id: String(row.instalmentId),
      sequence: row.sequence,
      isDeposit: row.sequence === 0,
      dueDate: row.dueDate,
      amountDueMinor: row.amountDueMinor,
      paidMinor: row.paidMinor,
      owedMinor: row.amountDueMinor - row.paidMinor,
      state: instalmentState(row, today, isActive),
    }));
    const overdue = instalments.filter((row) => row.state === InstalmentState.Overdue);
    const next = isActive ? instalments.find((row) => row.owedMinor > 0 && row.dueDate >= today) : undefined;
    const figures: IPublicSaleFigures = {
      dueMinor: sum(instalments.map((row) => row.amountDueMinor)),
      paidMinor: account.paidMinor,
      balanceMinor: account.balanceMinor,
      creditMinor: account.creditMinor,
      overdueMinor: sum(overdue.map((row) => row.owedMinor)),
      overdueCount: overdue.length,
      overdueSince: overdue[0]?.dueDate,
      nextDueDate: next?.dueDate,
      nextDueMinor: next?.owedMinor,
      refundedMinor: account.refundedMinor,
      reversedMinor: account.reversedMinor,
      isFullyPaid: account.isFullyPaid,
    };
    const status = !isActive
      ? SaleStatus.Cancelled
      : account.isFullyPaid
        ? SaleStatus.FullyPaid
        : overdue.length
          ? SaleStatus.Overdue
          : SaleStatus.OnTrack;
    return { figures, instalments, status };
  }

  // `buyers`: names already read (Part B: the detail has just read the buyer).
  public async load(sales: ISale[], today: string, knownBuyers?: Pick<IBuyer, "_id" | "name" | "removedAt">[]): Promise<IPublicSale[]> {
    const ids = sales.map((sale) => sale._id);
    const [accounts, units, estates, buyers] = await Promise.all([
      SaleAccount.find({ saleId: { $in: ids } }).lean<ISaleAccount[]>(),
      Unit.find({ _id: { $in: sales.map((sale) => sale.unitId) } }).setOptions({ withDeleted: true }).select("label house").lean(),
      Estate.find({ _id: { $in: sales.map((sale) => sale.estateId) } }).setOptions({ withDeleted: true }).select("name").lean(),
      knownBuyers ?? Buyer.find({ _id: { $in: sales.map((sale) => sale.buyerId) } }).setOptions({ withDeleted: true }).select("name removedAt").lean(),
    ]);
    const byId = <T extends { _id: Types.ObjectId }>(rows: T[]) => new Map(rows.map((row) => [String(row._id), row]));
    const accountBySale = new Map(accounts.map((account) => [String(account.saleId), account]));
    const unitById = byId(units);
    const estateById = byId(estates);
    const buyerById = byId(buyers);

    return sales.map((sale) => {
      const account = accountBySale.get(String(sale._id));
      if (!account) throw new Error("Ledger invariant broken: a sale has no SaleAccount.");
      const { figures, instalments, status } = this.figures(account, sale.isActive, today);
      return {
        id: String(sale._id),
        buyer: buyerRef(sale.buyerId, buyerById.get(String(sale.buyerId))),
        unit: { id: String(sale.unitId), label: unitById.get(String(sale.unitId))?.label ?? "", details: houseLine(unitById.get(String(sale.unitId))?.house) || undefined },
        estate: { id: String(sale.estateId), name: estateById.get(String(sale.estateId))?.name ?? "" },
        priceMinor: sale.priceMinor,
        depositMinor: sale.depositMinor,
        currency: sale.currency,
        saleDate: sale.saleDate,
        plan: publicPlan(sale.planSnapshot),
        status,
        isActive: sale.isActive,
        cancelledAt: sale.cancelledAt,
        cancelReason: sale.cancelReason,
        createdAt: sale.createdAt,
        figures,
        instalments,
      };
    });
  }

  // The buyer, if this user may see them (404 otherwise, as for buyers).
  public async buyerInScope(user: IUser, buyerId: Types.ObjectId | string) {
    const buyer = await Buyer.findById(buyerId).lean<IBuyer>();
    if (!buyer || !buyerService.canSee(user, buyer)) throw new AppError(404, "Buyer not found.");
    return buyer;
  }

  // The sale, if this user may see it (404 otherwise).
  public async saleInScope(user: IUser, saleId: string) {
    return (await this.saleAndBuyerInScope(user, saleId)).sale;
  }

  private async saleAndBuyerInScope(user: IUser, saleId: string) {
    const sale = await Sale.findById(saleId).lean<ISale>();
    if (!sale) throw new AppError(404, SALE_NOT_FOUND);
    const buyer = await Buyer.findById(sale.buyerId).setOptions({ withDeleted: true }).lean<IBuyer>();
    if (!buyer || !buyerService.canSee(user, buyer)) throw new AppError(404, SALE_NOT_FOUND);
    return { sale, buyer };
  }

  // Part B: the buyer read for the access check names the sale too, and the
  // buyer's unapplied money is read beside the sale's figures.
  public async detail(user: IUser, saleId: string, timezone: string) {
    const { sale, buyer } = await this.saleAndBuyerInScope(user, saleId);
    const [[publicSale], unappliedMinor] = await Promise.all([this.load([sale], this.today(timezone), [buyer]), this.unappliedFor(sale.buyerId)]);
    return { sale: publicSale, unappliedMinor };
  }

  public async listForBuyer(user: IUser, buyerId: string, timezone: string) {
    const buyer = await this.buyerInScope(user, buyerId);
    const [sales, held] = await Promise.all([Sale.find({ buyerId: buyer._id }).sort({ isActive: -1, createdAt: -1 }).lean<ISale[]>(), this.heldPayments(buyer._id)]);
    return { sales: await this.load(sales, this.today(timezone), [buyer]), unappliedMinor: sum(held.map((row) => row.unappliedMinor)), heldPayments: held };
  }

  // Every payment that has touched the sale, with its status (P4-S3).
  public async payments(user: IUser, saleId: string) {
    const sale = await this.saleInScope(user, saleId);
    return { payments: await paymentService.forSale(user, sale._id) };
  }

  // Where the sale stood at the end of a past day (04 §2): as the books said
  // then, or as corrected since.
  public async position(user: IUser, saleId: string, asOf: string, view: HistoryView, timezone: string) {
    const sale = await this.saleInScope(user, saleId);
    if (asOf > this.today(timezone)) throw new AppError(400, "Choose today or a day before.");
    return { position: await ledgerHistory.salePosition(sale._id, asOf, view) };
  }

  // The confirmed payments holding money on the buyer, not on any sale
  // (Q23), oldest first: the buyer page links to each.
  public async heldPayments(buyerId: Types.ObjectId) {
    const states = await PaymentState.find({ currentBuyerId: buyerId, verificationStatus: VerificationStatus.Confirmed, unappliedMinor: { $gt: 0 } })
      .select("paymentId unappliedMinor paidAt")
      .sort({ paidAt: 1, _id: 1 })
      .lean();
    return states.map((state) => ({ id: String(state.paymentId), unappliedMinor: state.unappliedMinor, paidAt: state.paidAt.toISOString() }));
  }

  // The buyer's money held on them, not on any sale (Q23).
  public async unappliedFor(buyerId: Types.ObjectId) {
    const states = await PaymentState.find({ currentBuyerId: buyerId, verificationStatus: VerificationStatus.Confirmed, unappliedMinor: { $gt: 0 } })
      .select("unappliedMinor")
      .lean();
    return sum(states.map((state) => state.unappliedMinor));
  }
}

export const saleService = new SaleService();
