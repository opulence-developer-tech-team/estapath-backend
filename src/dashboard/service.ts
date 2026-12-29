import { Buyer } from "../buyer/entity";
import { BuyerStage } from "../buyer/enum";
import { overdueFollowUpQuery } from "../buyer/followUp";
import { IBuyer, IStageCounts } from "../buyer/interface";
import { buyerService } from "../buyer/service";
import { Inspection } from "../inspection/entity";
import { InspectionStatus } from "../inspection/enum";
import { IInspection } from "../inspection/interface";
import { inspectionService } from "../inspection/service";
import { IUser } from "../user/interface";
import { Role } from "../user/enum";
import { userService } from "../user/service";
import { zonedTime } from "../utils/zonedTime";
import { metricsService } from "../metrics/service";
import { collectionsService } from "../collections/service";
import { DASHBOARD_LIMITS } from "./constants";
import { IDashboard } from "./interface";

type BuyerRow = Omit<IBuyer, "softDelete">;

const BUYER_FIELDS = "name phoneE164 stage source assignedUserId nextAction nextActionAt lastContactAt enquiredAt updatedAt createdAt";

// Every query here runs in the request's organisation (tenant plugin).
class DashboardService {
  // One round of queries, side by side. A sales rep's figures cover only
  // the buyers assigned to them and those buyers' inspections.
  public async summary(user: IUser, timeZone: string, currency: string, now = new Date()): Promise<IDashboard> {
    const isOwner = user.role === Role.OwnerAdmin;
    const scope = buyerService.scopeFor(user);
    const monthStart = zonedTime.startOfMonth(now, timeZone);
    const weekStart = zonedTime.startOfWeek(now, timeZone);
    const weekEnd = zonedTime.addDays(weekStart, 7, timeZone);
    const todayStart = zonedTime.startOfDay(now, timeZone);
    const todayEnd = zonedTime.addDays(todayStart, 1, timeZone);
    const { attention, recentBuyers } = DASHBOARD_LIMITS;

    // A rep's inspections: those of their buyers.
    const myBuyerIds = isOwner ? null : await Buyer.find(scope).distinct("_id");
    const inspectionScope = myBuyerIds ? { buyerId: { $in: myBuyerIds } } : {};
    const overdue = { ...scope, ...overdueFollowUpQuery(now, timeZone) };
    const today = { ...inspectionScope, buyerRemovedAt: { $exists: false }, status: InspectionStatus.Scheduled, scheduledAt: { $gte: todayStart, $lt: todayEnd } };
    const unassigned = { assignedUserId: { $exists: false }, stage: { $ne: BuyerStage.Lost } };

    const [enquiredThisMonth, inspectionsThisWeek, grouped, overdueCount, overdueRows, todayCount, todayRows, unassignedCount, unassignedRows, recentRows, team, collections] =
      await Promise.all([
        metricsService.enquiredThisMonth(user, { timezone: timeZone, currency }, now),
        Inspection.countDocuments({ ...inspectionScope, status: { $ne: InspectionStatus.Cancelled }, scheduledAt: { $gte: weekStart, $lt: weekEnd } }),
        Buyer.aggregate<{ _id: BuyerStage; count: number }>([{ $match: scope }, { $group: { _id: "$stage", count: { $sum: 1 } } }]),
        Buyer.countDocuments(overdue),
        Buyer.find(overdue).sort({ nextActionAt: 1, _id: 1 }).limit(attention).select(BUYER_FIELDS).lean<BuyerRow[]>(),
        Inspection.countDocuments(today),
        Inspection.find(today).sort({ scheduledAt: 1, _id: 1 }).limit(attention).lean<IInspection[]>(),
        isOwner ? Buyer.countDocuments(unassigned) : Promise.resolve(0),
        isOwner ? Buyer.find(unassigned).sort({ enquiredAt: -1, _id: -1 }).limit(attention).select(BUYER_FIELDS).lean<BuyerRow[]>() : Promise.resolve([]),
        Buyer.find(scope).sort({ createdAt: -1, _id: -1 }).limit(recentBuyers).select(BUYER_FIELDS).lean<BuyerRow[]>(),
        userService.listTeam(),
        collectionsService.summary(user, timeZone, currency, attention, now),
      ]);

    const stageCounts = { ...Object.fromEntries(Object.values(BuyerStage).map((stage) => [stage, 0])), total: 0 } as IStageCounts;
    for (const { _id, count } of grouped) {
      stageCounts[_id] = count;
      stageCounts.total += count;
    }
    const names = new Map(team.map((member) => [String(member._id), `${member.firstName} ${member.lastName}`.trim()]));
    const summaries = (rows: BuyerRow[]) => rows.map((row) => buyerService.toSummary(row, names));
    const inspectionNames = await inspectionService.names(todayRows);

    return {
      monthStart,
      weekStart,
      weekEnd,
      todayStart,
      enquiredThisMonth,
      inspectionsThisWeek,
      stageCounts,
      collections: { currency, collectedMinor: collections.totals.collectedMinor, pendingMinor: collections.totals.pendingMinor },
      attention: {
        overdueNextActions: { count: overdueCount, items: summaries(overdueRows) },
        inspectionsToday: { count: todayCount, items: todayRows.map((row) => inspectionService.toPublic(row, inspectionNames)) },
        overdueInstalments: collections.overdue,
        ...(isOwner && { unassigned: { count: unassignedCount, items: summaries(unassignedRows) } }),
      },
      recentBuyers: summaries(recentRows),
    };
  }
}

export const dashboardService = new DashboardService();
