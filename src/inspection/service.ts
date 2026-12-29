import { ClientSession, Types } from "mongoose";
import { needsOutcome } from "./written";
import { Inspection } from "./entity";
import { IInspection, IListInspectionsQuery, IPublicInspection } from "./interface";
import { Buyer } from "../buyer/entity";
import { Estate } from "../estate/entity";
import { Unit } from "../unit/entity";
import { IUser } from "../user/interface";
import { Role } from "../user/enum";
import { userService } from "../user/service";

type Names = { buyers: Map<string, string>; estates: Map<string, string>; units: Map<string, string>; users: Map<string, string> };

const idsOf = (values: (Types.ObjectId | undefined)[]) => [...new Set(values.filter(Boolean).map(String))].map((id) => new Types.ObjectId(id));

// Every query here runs in the request's organisation (tenant plugin).
class InspectionService {
  public async create(input: Partial<IInspection>, session: ClientSession) {
    const [inspection] = await Inspection.create([input], { session });
    return inspection;
  }

  public async findById(id: Types.ObjectId | string, session?: ClientSession) {
    return Inspection.findById(id).session(session ?? null);
  }

  // Sales reps see the inspections of the buyers assigned to them.
  public async list(query: IListInspectionsQuery, user: IUser) {
    const filter: Record<string, unknown> = { buyerRemovedAt: { $exists: false } };
    if (query.buyerId) filter.buyerId = new Types.ObjectId(query.buyerId);
    if (user.role !== Role.OwnerAdmin) {
      const mine = await Buyer.find({ assignedUserId: user._id, ...(query.buyerId && { _id: query.buyerId }) }).distinct("_id");
      filter.buyerId = { $in: mine };
    }
    // A group day is one line of its own there (17 §C1), not a hundred here.
    if (!query.buyerId) filter.isOnDay = { $ne: true };
    if (query.status) filter.status = query.status;
    if (query.from || query.to) filter.scheduledAt = { ...(query.from && { $gte: query.from }), ...(query.to && { $lt: query.to }) };
    // Upcoming lists read soonest first; a buyer's history newest first.
    const sort: Record<string, 1 | -1> = query.buyerId ? { scheduledAt: -1, _id: -1 } : { scheduledAt: 1, _id: 1 };
    return Inspection.find(filter).sort(sort).limit(query.limit).lean<IInspection[]>();
  }

  // The names on a page of inspections, read side by side.
  public async names(inspections: Pick<IInspection, "buyerId" | "estateId" | "unitId" | "handledByUserId">[]): Promise<Names> {
    // No inspections, no names to read (Part B: the dashboard on most days).
    if (!inspections.length) return { buyers: new Map(), estates: new Map(), units: new Map(), users: new Map() };
    const [buyers, estates, units, users] = await Promise.all([
      Buyer.find({ _id: { $in: idsOf(inspections.map((i) => i.buyerId)) } }).setOptions({ withDeleted: true }).select("name").lean(),
      Estate.find({ _id: { $in: idsOf(inspections.map((i) => i.estateId)) } }).setOptions({ withDeleted: true }).select("name").lean(),
      Unit.find({ _id: { $in: idsOf(inspections.map((i) => i.unitId)) } }).setOptions({ withDeleted: true }).select("label").lean(),
      userService.namesByIds(idsOf(inspections.map((i) => i.handledByUserId))),
    ]);
    return {
      buyers: new Map(buyers.map((b) => [String(b._id), b.name])),
      estates: new Map(estates.map((e) => [String(e._id), e.name])),
      units: new Map(units.map((u) => [String(u._id), u.label])),
      users,
    };
  }

  public toPublic(inspection: IInspection, names: Names): IPublicInspection {
    const id = (value?: Types.ObjectId) => (value ? String(value) : undefined);
    const unitId = id(inspection.unitId);
    const handledBy = id(inspection.handledByUserId);
    const outcome = inspection.outcome;
    return {
      id: String(inspection._id),
      buyer: { id: String(inspection.buyerId), name: names.buyers.get(String(inspection.buyerId)) ?? "" },
      estate: { id: String(inspection.estateId), name: names.estates.get(String(inspection.estateId)) ?? "" },
      unit: unitId ? { id: unitId, label: names.units.get(unitId) ?? "" } : undefined,
      type: inspection.type,
      scheduledAt: inspection.scheduledAt,
      timezone: inspection.timezone,
      status: inspection.status,
      statusChangedAt: inspection.statusChangedAt,
      cancelReason: inspection.cancelReason,
      needsOutcome: needsOutcome(inspection),
      outcome: outcome
        ? {
            interestLevel: outcome.interestLevel,
            objections: outcome.objections ?? [],
            notes: outcome.notes,
            unitIdsOfInterest: (outcome.unitIdsOfInterest ?? []).map(String),
            nextAction: outcome.nextAction,
            nextActionAt: outcome.nextActionAt,
            repNote: outcome.repNote,
            aiSuggestionId: id(outcome.aiSuggestionId),
          }
        : undefined,
      handledBy: handledBy ? { id: handledBy, name: names.users.get(handledBy) ?? "" } : undefined,
      ...(inspection.isOnDay && { day: { id: String(inspection.inspectionDayId), guests: inspection.guests ?? 0 } }),
      createdAt: inspection.createdAt,
    };
  }
}

export const inspectionService = new InspectionService();
