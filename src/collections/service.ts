import { Types } from "mongoose";
import { Sale } from "../sale/entity";
import { ISale } from "../sale/interface";
import { SaleAccount } from "../saleAccount/entity";
import { ISaleAccount } from "../saleAccount/interface";
import { PaymentState } from "../paymentState/entity";
import { VerificationStatus } from "../paymentState/enum";
import { Buyer } from "../buyer/entity";
import { Unit } from "../unit/entity";
import { Estate } from "../estate/entity";
import { IUser } from "../user/interface";
import { paymentService } from "../payment/service";
import { userService } from "../user/service";
import { zonedTime } from "../utils/zonedTime";
import { DUE_SOON_DAYS } from "./constants";
import { ICollections, ICollectionsTotals, IOverdueSale } from "./interface";

const byId = <T extends { _id: Types.ObjectId }>(rows: T[]) => new Map(rows.map((row) => [String(row._id), row]));

interface IOverdueRow {
  saleId: Types.ObjectId;
  overdueMinor: number;
  overdueCount: number;
  overdueSince: string;
  pendingMinor: number;
}

/**
 * Collections (P4-S4), computed live from the SaleAccount and PaymentState
 * caches. Every query runs in the request's organisation (tenant plugin);
 * a sales rep's figures cover only the buyers assigned to them.
 *
 * Q39: a sale is "covered" when the payments matched to it and still
 * waiting to be verified add up to at least what is overdue on it. Covered
 * sales leave the overdue figures and list (counted apart in coveredMinor),
 * so nobody chases a buyer whose money is already in.
 */
class CollectionsService {
  // The month's money by verification outcome, by the date the buyer paid.
  private async month(repBuyers: Types.ObjectId[] | null, monthStart: Date) {
    const rows = await PaymentState.aggregate<{ _id: VerificationStatus; minor: number; count: number }>([
      {
        $match: {
          paidAt: { $gte: monthStart },
          verificationStatus: { $in: [VerificationStatus.Confirmed, VerificationStatus.PendingVerification] },
          ...(repBuyers && { currentBuyerId: { $in: repBuyers } }),
        },
      },
      { $group: { _id: "$verificationStatus", minor: { $sum: { $subtract: ["$amountMinor", "$reversedMinor"] } }, count: { $sum: 1 } } },
    ]);
    const of = (status: VerificationStatus) => rows.find((row) => row._id === status) ?? { minor: 0, count: 0 };
    return { confirmed: of(VerificationStatus.Confirmed), pending: of(VerificationStatus.PendingVerification) };
  }

  // The active, not fully paid sales this user sees, with their figures.
  private async openAccounts(repBuyers: Types.ObjectId[] | null) {
    if (!repBuyers) return SaleAccount.find({ isActive: true, isFullyPaid: false }).lean<ISaleAccount[]>();
    const saleIds = await Sale.find({ buyerId: { $in: repBuyers }, isActive: true }).distinct("_id");
    return SaleAccount.find({ saleId: { $in: saleIds }, isActive: true, isFullyPaid: false }).lean<ISaleAccount[]>();
  }

  // Pending money matched to each of these sales.
  private async pendingBySale(saleIds: Types.ObjectId[]) {
    if (!saleIds.length) return new Map<string, number>();
    const rows = await PaymentState.aggregate<{ _id: Types.ObjectId; minor: number }>([
      { $match: { currentSaleId: { $in: saleIds }, verificationStatus: VerificationStatus.PendingVerification } },
      { $group: { _id: "$currentSaleId", minor: { $sum: "$amountMinor" } } },
    ]);
    return new Map(rows.map((row) => [String(row._id), row.minor]));
  }

  private async describe(rows: IOverdueRow[], today: string): Promise<IOverdueSale[]> {
    if (!rows.length) return [];
    const sales = await Sale.find({ _id: { $in: rows.map((row) => row.saleId) } }).lean<ISale[]>();
    const [buyers, units, estates, team] = await Promise.all([
      Buyer.find({ _id: { $in: sales.map((sale) => sale.buyerId) } }).setOptions({ withDeleted: true }).select("name assignedUserId").lean(),
      Unit.find({ _id: { $in: sales.map((sale) => sale.unitId) } }).setOptions({ withDeleted: true }).select("label").lean(),
      Estate.find({ _id: { $in: sales.map((sale) => sale.estateId) } }).setOptions({ withDeleted: true }).select("name").lean(),
      userService.listTeam(),
    ]);
    const saleById = byId(sales);
    const buyerById = byId(buyers);
    const unitById = byId(units);
    const estateById = byId(estates);
    const names = new Map(team.map((member) => [String(member._id), `${member.firstName} ${member.lastName}`.trim()]));
    return rows.flatMap((row) => {
      const sale = saleById.get(String(row.saleId));
      if (!sale) return [];
      const buyer = buyerById.get(String(sale.buyerId));
      const repId = buyer?.assignedUserId ? String(buyer.assignedUserId) : undefined;
      return [
        {
          saleId: String(sale._id),
          buyer: { id: String(sale.buyerId), name: buyer?.name ?? "" },
          unit: { id: String(sale.unitId), label: unitById.get(String(sale.unitId))?.label ?? "" },
          estate: { id: String(sale.estateId), name: estateById.get(String(sale.estateId))?.name ?? "" },
          rep: repId ? { id: repId, name: names.get(repId) ?? "" } : undefined,
          overdueMinor: row.overdueMinor,
          overdueCount: row.overdueCount,
          overdueSince: row.overdueSince,
          daysOverdue: zonedTime.daysBetween(row.overdueSince, today),
          pendingMinor: row.pendingMinor,
        },
      ];
    });
  }

  public async summary(user: IUser, timeZone: string, currency: string, listLimit: number, now = new Date()): Promise<ICollections> {
    const today = zonedTime.calendarDate(now, timeZone);
    const monthStart = zonedTime.startOfMonth(now, timeZone);
    const weekEnd = zonedTime.addCalendarDays(today, DUE_SOON_DAYS.week);
    const monthEnd = zonedTime.addCalendarDays(today, DUE_SOON_DAYS.month);
    const repBuyers = await paymentService.repBuyerIds(user);

    const [month, accounts] = await Promise.all([this.month(repBuyers, monthStart), this.openAccounts(repBuyers)]);

    const totals: ICollectionsTotals = {
      currency,
      today,
      monthStart,
      collectedMinor: month.confirmed.minor,
      collectedCount: month.confirmed.count,
      pendingMinor: month.pending.minor,
      pendingCount: month.pending.count,
      overdueMinor: 0,
      overdueBuyers: 0,
      overdueSales: 0,
      coveredMinor: 0,
      coveredSales: 0,
      dueNext7Minor: 0,
      dueNext7Count: 0,
      dueNext30Minor: 0,
      dueNext30Count: 0,
    };

    const overdue: IOverdueRow[] = [];
    for (const account of accounts) {
      let overdueMinor = 0;
      let overdueCount = 0;
      let overdueSince: string | undefined;
      for (const row of account.instalments) {
        const owed = row.amountDueMinor - row.paidMinor;
        if (owed <= 0) continue;
        if (row.dueDate < today) {
          overdueMinor += owed;
          overdueCount += 1;
          if (!overdueSince || row.dueDate < overdueSince) overdueSince = row.dueDate;
        } else if (row.dueDate < monthEnd) {
          totals.dueNext30Minor += owed;
          totals.dueNext30Count += 1;
          if (row.dueDate < weekEnd) {
            totals.dueNext7Minor += owed;
            totals.dueNext7Count += 1;
          }
        }
      }
      if (overdueSince) overdue.push({ saleId: account.saleId, overdueMinor, overdueCount, overdueSince, pendingMinor: 0 });
    }

    const pending = await this.pendingBySale(overdue.map((row) => row.saleId));
    const uncovered: IOverdueRow[] = [];
    for (const row of overdue) {
      row.pendingMinor = pending.get(String(row.saleId)) ?? 0;
      if (row.pendingMinor >= row.overdueMinor) {
        totals.coveredMinor += row.overdueMinor;
        totals.coveredSales += 1;
      } else {
        uncovered.push(row);
        totals.overdueMinor += row.overdueMinor;
      }
    }
    totals.overdueSales = uncovered.length;
    if (uncovered.length) {
      const buyers = await Sale.find({ _id: { $in: uncovered.map((row) => row.saleId) } }).distinct("buyerId");
      totals.overdueBuyers = buyers.length;
    }

    // Most overdue first: the oldest unpaid due date, then the larger amount.
    uncovered.sort((a, b) => a.overdueSince.localeCompare(b.overdueSince) || b.overdueMinor - a.overdueMinor || String(a.saleId).localeCompare(String(b.saleId)));
    return { totals, overdue: { count: uncovered.length, items: await this.describe(uncovered.slice(0, listLimit), today) } };
  }
}

export const collectionsService = new CollectionsService();
