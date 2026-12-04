import { ClientSession, Types } from "mongoose";
import { PaymentPlan } from "./entity";
import { IListPaymentPlansQuery, IPaymentPlan, IPaymentPlanInput, IPublicPaymentPlan } from "./interface";
import { CASE_INSENSITIVE } from "../utils/collation";

// Every query here runs in the request's organisation (tenant plugin).
class PaymentPlanService {
  public async createPlan(
    input: IPaymentPlanInput & { estateId: Types.ObjectId; currency: string; createdBy: Types.ObjectId },
    session?: ClientSession
  ) {
    const [plan] = await PaymentPlan.create([input], { session });
    return plan;
  }

  // Active plans first, then by name.
  public async list(query: IListPaymentPlansQuery) {
    return PaymentPlan.find({ estateId: query.estateId }).collation(CASE_INSENSITIVE).sort({ isActive: -1, name: 1 }).lean();
  }

  public async findById(id: Types.ObjectId | string, session?: ClientSession) {
    return PaymentPlan.findById(id).session(session ?? null);
  }

  // Same name in the same estate, any letter case (the index's collation).
  public async nameTaken(estateId: Types.ObjectId, name: string, exceptId?: Types.ObjectId, session?: ClientSession) {
    const filter: Record<string, unknown> = { estateId, name: name.trim() };
    if (exceptId) filter._id = { $ne: exceptId };
    return Boolean(await PaymentPlan.exists(filter).collation(CASE_INSENSITIVE).session(session ?? null));
  }

  // Fields that don't apply to the chosen deposit type or rule are cleared.
  public async update(plan: IPaymentPlan, input: IPaymentPlanInput, session?: ClientSession) {
    plan.set({
      name: input.name,
      depositType: input.depositType,
      depositMinor: input.depositMinor,
      depositBasisPoints: input.depositBasisPoints,
      instalmentCount: input.instalmentCount,
      instalmentAmountRule: input.instalmentAmountRule,
      instalmentAmountMinor: input.instalmentAmountMinor,
      frequency: input.frequency,
    });
    return plan.save({ session });
  }

  public async setActive(plan: IPaymentPlan, isActive: boolean, session?: ClientSession) {
    plan.isActive = isActive;
    return plan.save({ session });
  }

  // Active plans per estate, in one aggregation.
  public async activeCountsByEstate(estateIds: Types.ObjectId[]) {
    const rows: { _id: Types.ObjectId; count: number }[] = await PaymentPlan.aggregate([
      { $match: { estateId: { $in: estateIds }, isActive: true } },
      { $group: { _id: "$estateId", count: { $sum: 1 } } },
    ]);
    return new Map(rows.map((row) => [String(row._id), row.count]));
  }

  public toPublic(
    plan: Pick<
      IPaymentPlan,
      | "_id"
      | "estateId"
      | "name"
      | "depositType"
      | "depositMinor"
      | "depositBasisPoints"
      | "instalmentCount"
      | "instalmentAmountRule"
      | "instalmentAmountMinor"
      | "frequency"
      | "currency"
      | "isActive"
      | "createdAt"
      | "updatedAt"
    >
  ): IPublicPaymentPlan {
    return {
      id: String(plan._id),
      estateId: String(plan.estateId),
      name: plan.name,
      depositType: plan.depositType,
      ...(plan.depositMinor != null && { depositMinor: plan.depositMinor }),
      ...(plan.depositBasisPoints != null && { depositBasisPoints: plan.depositBasisPoints }),
      instalmentCount: plan.instalmentCount,
      instalmentAmountRule: plan.instalmentAmountRule,
      ...(plan.instalmentAmountMinor != null && { instalmentAmountMinor: plan.instalmentAmountMinor }),
      frequency: plan.frequency,
      currency: plan.currency,
      isActive: plan.isActive,
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
    };
  }
}

export const paymentPlanService = new PaymentPlanService();
