import { ClientSession, Types } from "mongoose";
import { Unit } from "./entity";
import { publicHouse } from "./house";
import { UnitStatus } from "./enum";
import { IListUnitsQuery, IPublicUnit, IUnit, IUnitCounts, IUnitInput } from "./interface";
import { CASE_INSENSITIVE } from "../utils/collation";

const emptyCounts = (): IUnitCounts => ({ total: 0, available: 0, reserved: 0, sold: 0, allocated: 0 });

// Every query here runs in the request's organisation (tenant plugin).
class UnitService {
  public async createUnit(
    input: IUnitInput & { estateId: Types.ObjectId; currency: string; createdBy: Types.ObjectId },
    session?: ClientSession
  ) {
    const [unit] = await Unit.create([{ ...input, statusChangedAt: new Date() }], { session });
    return unit;
  }

  // Natural order: "A-2" before "A-10".
  public async list(query: IListUnitsQuery) {
    return Unit.find({ estateId: query.estateId, ...(query.status && { status: query.status }) })
      .collation({ locale: "en", numericOrdering: true })
      .sort({ label: 1 })
      .lean();
  }

  public async findById(id: Types.ObjectId | string, session?: ClientSession) {
    return Unit.findById(id).session(session ?? null);
  }

  // Same label in the same estate, any letter case (the index's collation).
  public async labelTaken(estateId: Types.ObjectId, label: string, exceptId?: Types.ObjectId, session?: ClientSession) {
    const filter: Record<string, unknown> = { estateId, label: label.trim() };
    if (exceptId) filter._id = { $ne: exceptId };
    return Boolean(await Unit.exists(filter).collation(CASE_INSENSITIVE).session(session ?? null));
  }

  public async update(unit: IUnit, input: IUnitInput, session?: ClientSession) {
    unit.set({ label: input.label, type: input.type, size: input.size, priceMinor: input.priceMinor, house: input.house ?? undefined });
    return unit.save({ session });
  }

  public async setStatus(unit: IUnit, status: UnitStatus, session?: ClientSession) {
    unit.status = status;
    unit.statusChangedAt = new Date();
    return unit.save({ session });
  }

  // Any priced unit (even deleted): the organisation's currency is then fixed.
  public async anyPriced() {
    return Boolean(await Unit.exists({}).setOptions({ withDeleted: true }));
  }

  // Units by status for each estate, in one aggregation.
  public async countsByEstate(estateIds: Types.ObjectId[]) {
    const rows: { _id: { estateId: Types.ObjectId; status: UnitStatus }; count: number }[] = await Unit.aggregate([
      { $match: { estateId: { $in: estateIds } } },
      { $group: { _id: { estateId: "$estateId", status: "$status" }, count: { $sum: 1 } } },
    ]);
    const counts = new Map<string, IUnitCounts>();
    for (const { _id, count } of rows) {
      const key = String(_id.estateId);
      const entry = counts.get(key) ?? emptyCounts();
      entry[_id.status] += count;
      entry.total += count;
      counts.set(key, entry);
    }
    return counts;
  }

  public emptyCounts = emptyCounts;

  public toPublic(unit: Pick<IUnit, "_id" | "estateId" | "label" | "type" | "size" | "priceMinor" | "house" | "currency" | "status" | "statusChangedAt" | "createdAt" | "updatedAt">): IPublicUnit {
    return {
      id: String(unit._id),
      estateId: String(unit.estateId),
      label: unit.label,
      type: unit.type,
      size: { value: unit.size.value, unit: unit.size.unit },
      priceMinor: unit.priceMinor,
      house: publicHouse(unit.house),
      currency: unit.currency,
      status: unit.status,
      statusChangedAt: unit.statusChangedAt,
      createdAt: unit.createdAt,
      updatedAt: unit.updatedAt,
    };
  }
}

export const unitService = new UnitService();
