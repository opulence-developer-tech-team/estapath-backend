import { Response } from "express";
import { ClientSession, Types } from "mongoose";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { AppError, duplicateAs409 } from "../utils/error";
import { utils } from "../utils";
import { transactionUtil } from "../utils/transaction";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { estateService } from "../estate/service";
import { EstateStatus } from "../estate/enum";
import { paymentPlanService } from "./service";
import { DepositType, InstalmentAmountRule } from "./enum";
import { ICreatePaymentPlanInput, IPaymentPlanActiveInput, IPaymentPlanInput } from "./interface";

const NAME_TAKEN = "This estate already has a payment plan with this name.";

// Only the fields the validator accepted for the chosen type and rule.
const planInput = (input: IPaymentPlanInput): IPaymentPlanInput => ({
  name: input.name,
  depositType: input.depositType,
  depositMinor: input.depositType === DepositType.Fixed ? input.depositMinor : undefined,
  depositBasisPoints: input.depositType === DepositType.Percent ? input.depositBasisPoints : undefined,
  instalmentCount: input.instalmentCount,
  instalmentAmountRule: input.instalmentAmountRule,
  instalmentAmountMinor: input.instalmentAmountRule === InstalmentAmountRule.FixedAmount ? input.instalmentAmountMinor : undefined,
  frequency: input.frequency,
});

// With no instalments the deposit is the whole price: 100%, nothing fixed.
const checkOutright = (input: IPaymentPlanInput) => {
  if (input.instalmentCount > 0) return;
  if (input.depositType !== DepositType.Percent || input.depositBasisPoints !== 10_000 || input.instalmentAmountRule !== InstalmentAmountRule.EqualSplit) {
    throw new AppError(400, "With no instalments, the buyer pays 100% at once: choose a percentage deposit of 100.");
  }
};

const loadEstate = async (estateId: Types.ObjectId | string, session?: ClientSession, forChange = true) => {
  const estate = await estateService.findById(estateId, session);
  if (!estate) throw new AppError(404, "Estate not found.");
  if (forChange && estate.status === EstateStatus.Archived) {
    throw new AppError(409, "This estate is archived. Restore it to change its payment plans.");
  }
  return estate;
};

const loadPlan = async (id: string, session: ClientSession) => {
  const plan = await paymentPlanService.findById(id, session);
  if (!plan) throw new AppError(404, "Payment plan not found.");
  return plan;
};

class PaymentPlanController {
  public async list(_req: CustomRequest, res: Response) {
    const query = utils.input<{ estateId: string }>(res, RequestSource.Query);
    // The estate check and the list are read together (P2-FIX).
    const [, plans] = await Promise.all([loadEstate(query.estateId, undefined, false), paymentPlanService.list(query)]);

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Payment plans fetched successfully.",
      data: { paymentPlans: plans.map((plan) => paymentPlanService.toPublic(plan)) },
    });
  }

  public async create(req: CustomRequest, res: Response) {
    const body: ICreatePaymentPlanInput = req.body;
    const input = planInput(body);
    checkOutright(input);

    const plan = await transactionUtil
      .run(async (session) => {
        const estate = await loadEstate(body.estateId, session);
        if (await paymentPlanService.nameTaken(estate._id, input.name, undefined, session)) throw new AppError(409, NAME_TAKEN);
        const created = await paymentPlanService.createPlan(
          { ...input, estateId: estate._id, currency: req.organization!.currency, createdBy: req.userId! },
          session
        );
        await auditEventService.record(
          {
            action: AuditAction.PaymentPlanCreated,
            entity: AuditEntity.PaymentPlan,
            entityId: created._id,
            details: { name: created.name, estateId: String(estate._id), estateName: estate.name },
          },
          session
        );
        return created;
      })
      .catch(duplicateAs409(NAME_TAKEN));

    return utils.customResponse({
      status: 201,
      res,
      message: MessageResponse.Success,
      description: "Payment plan added.",
      data: { paymentPlan: paymentPlanService.toPublic(plan) },
    });
  }

  public async update(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input = planInput(req.body);
    checkOutright(input);

    const plan = await transactionUtil
      .run(async (session) => {
        const existing = await loadPlan(id, session);
        const estate = await loadEstate(existing.estateId, session);
        if (await paymentPlanService.nameTaken(estate._id, input.name, existing._id, session)) throw new AppError(409, NAME_TAKEN);
        const previousName = existing.name;
        await paymentPlanService.update(existing, input, session);
        await auditEventService.record(
          {
            action: AuditAction.PaymentPlanUpdated,
            entity: AuditEntity.PaymentPlan,
            entityId: existing._id,
            details: {
              name: existing.name,
              estateId: String(estate._id),
              estateName: estate.name,
              ...(previousName !== existing.name && { previousName }),
            },
          },
          session
        );
        return existing;
      })
      .catch(duplicateAs409(NAME_TAKEN));

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Payment plan saved.",
      data: { paymentPlan: paymentPlanService.toPublic(plan) },
    });
  }

  // Stop or start offering a plan; it stays on record either way.
  public async setActive(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { isActive }: IPaymentPlanActiveInput = req.body;

    const plan = await transactionUtil.run(async (session) => {
      const existing = await loadPlan(id, session);
      const estate = await loadEstate(existing.estateId, session);
      if (existing.isActive === isActive) return existing;
      await paymentPlanService.setActive(existing, isActive, session);
      await auditEventService.record(
        {
          action: isActive ? AuditAction.PaymentPlanActivated : AuditAction.PaymentPlanDeactivated,
          entity: AuditEntity.PaymentPlan,
          entityId: existing._id,
          details: { name: existing.name, estateId: String(estate._id), estateName: estate.name },
        },
        session
      );
      return existing;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: isActive ? "Payment plan offered again." : "Payment plan no longer offered.",
      data: { paymentPlan: paymentPlanService.toPublic(plan) },
    });
  }

  public async remove(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);

    await transactionUtil.run(async (session) => {
      const existing = await loadPlan(id, session);
      const estate = await loadEstate(existing.estateId, session);
      await existing.softDelete(req.userId!, session);
      await auditEventService.record(
        {
          action: AuditAction.PaymentPlanDeleted,
          entity: AuditEntity.PaymentPlan,
          entityId: existing._id,
          details: { name: existing.name, estateId: String(estate._id), estateName: estate.name },
        },
        session
      );
    });

    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Payment plan removed.", data: null });
  }
}

export const paymentPlanController = new PaymentPlanController();
