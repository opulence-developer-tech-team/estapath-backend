import { Response } from "express";
import { ClientSession, Types } from "mongoose";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { AppError, duplicateAs409 } from "../utils/error";
import { utils } from "../utils";
import { transactionUtil } from "../utils/transaction";
import { marketConfig } from "../config/market";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { IOrganization } from "../organization/interface";
import { estateService } from "../estate/service";
import { EstateStatus } from "../estate/enum";
import { unitService } from "./service";
import { UnitStatus } from "./enum";
import { houseLine, publicHouse } from "./house";
import { ICreateUnitInput, IListUnitsQuery, IUnit, IUnitInput, IUnitStatusInput } from "./interface";

const LABEL_TAKEN = "This estate already has a plot or unit with this number.";
const LOCKED = "Sold and allocated units come from a sale and can't be changed here.";

const checkSizeUnit = (organization: IOrganization, input: IUnitInput) => {
  const units = marketConfig.get(organization.country)?.sizeUnits ?? [];
  if (units.length && !units.includes(input.size.unit)) {
    throw new AppError(400, "Please choose a size unit from the list.");
  }
};

const unitInput = (input: IUnitInput): IUnitInput => ({
  label: input.label,
  type: input.type,
  size: { value: input.size.value, unit: input.size.unit },
  priceMinor: input.priceMinor,
  house: publicHouse(input.house),
});

// The estate must exist in this organisation; changes need it active.
const loadEstate = async (estateId: Types.ObjectId | string, session?: ClientSession, forChange = true) => {
  const estate = await estateService.findById(estateId, session);
  if (!estate) throw new AppError(404, "Estate not found.");
  if (forChange && estate.status === EstateStatus.Archived) {
    throw new AppError(409, "This estate is archived. Restore it to change its units.");
  }
  return estate;
};

const loadUnit = async (id: string, session: ClientSession) => {
  const unit = await unitService.findById(id, session);
  if (!unit) throw new AppError(404, "Unit not found.");
  return unit;
};

const assertEditable = (unit: IUnit) => {
  if (unit.status === UnitStatus.Sold || unit.status === UnitStatus.Allocated) throw new AppError(409, LOCKED);
};

class UnitController {
  public async list(_req: CustomRequest, res: Response) {
    const query = utils.input<IListUnitsQuery>(res, RequestSource.Query);
    // The estate check and the list are read together (P2-FIX); the list is
    // scoped to the organisation, so it is empty for anyone else's estate.
    const [, units] = await Promise.all([loadEstate(query.estateId, undefined, false), unitService.list(query)]);

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Units fetched successfully.",
      data: { units: units.map((unit) => unitService.toPublic(unit)) },
    });
  }

  public async create(req: CustomRequest, res: Response) {
    const body: ICreateUnitInput = req.body;
    const input = unitInput(body);
    checkSizeUnit(req.organization!, input);

    const unit = await transactionUtil
      .run(async (session) => {
        const estate = await loadEstate(body.estateId, session);
        if (await unitService.labelTaken(estate._id, input.label, undefined, session)) throw new AppError(409, LABEL_TAKEN);
        const created = await unitService.createUnit(
          { ...input, estateId: estate._id, currency: req.organization!.currency, createdBy: req.userId! },
          session
        );
        await auditEventService.record(
          {
            action: AuditAction.UnitCreated,
            entity: AuditEntity.Unit,
            entityId: created._id,
            details: { label: created.label, estateId: String(estate._id), estateName: estate.name },
          },
          session
        );
        return created;
      })
      .catch(duplicateAs409(LABEL_TAKEN));

    return utils.customResponse({
      status: 201,
      res,
      message: MessageResponse.Success,
      description: "Unit added.",
      data: { unit: unitService.toPublic(unit) },
    });
  }

  public async update(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input = unitInput(req.body);
    checkSizeUnit(req.organization!, input);

    const unit = await transactionUtil
      .run(async (session) => {
        const existing = await loadUnit(id, session);
        const estate = await loadEstate(existing.estateId, session);
        assertEditable(existing);
        if (await unitService.labelTaken(estate._id, input.label, existing._id, session)) throw new AppError(409, LABEL_TAKEN);
        const before = { label: existing.label, priceMinor: existing.priceMinor, house: houseLine(existing.house) };
        await unitService.update(existing, input, session);
        await auditEventService.record(
          {
            action: AuditAction.UnitUpdated,
            entity: AuditEntity.Unit,
            entityId: existing._id,
            details: {
              label: existing.label,
              estateId: String(estate._id),
              estateName: estate.name,
              ...(before.label !== existing.label && { previousLabel: before.label }),
              ...(before.priceMinor !== existing.priceMinor && {
                previousPriceMinor: before.priceMinor,
                priceMinor: existing.priceMinor,
                currency: existing.currency,
              }),
              ...(before.house !== houseLine(existing.house) && { previousHouse: before.house, house: houseLine(existing.house) }),
            },
          },
          session
        );
        return existing;
      })
      .catch(duplicateAs409(LABEL_TAKEN));

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Unit saved.",
      data: { unit: unitService.toPublic(unit) },
    });
  }

  public async setStatus(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { status }: IUnitStatusInput = req.body;

    const unit = await transactionUtil.run(async (session) => {
      const existing = await loadUnit(id, session);
      const estate = await loadEstate(existing.estateId, session);
      assertEditable(existing);
      if (existing.status === status) return existing;
      const previousStatus = existing.status;
      await unitService.setStatus(existing, status, session);
      await auditEventService.record(
        {
          action: AuditAction.UnitStatusChanged,
          entity: AuditEntity.Unit,
          entityId: existing._id,
          details: { label: existing.label, estateId: String(estate._id), estateName: estate.name, previousStatus, status },
        },
        session
      );
      return existing;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Unit status changed.",
      data: { unit: unitService.toPublic(unit) },
    });
  }

  public async remove(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);

    await transactionUtil.run(async (session) => {
      const existing = await loadUnit(id, session);
      const estate = await loadEstate(existing.estateId, session);
      assertEditable(existing);
      await existing.softDelete(req.userId!, session);
      await auditEventService.record(
        {
          action: AuditAction.UnitDeleted,
          entity: AuditEntity.Unit,
          entityId: existing._id,
          details: { label: existing.label, estateId: String(estate._id), estateName: estate.name },
        },
        session
      );
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Unit removed.",
      data: null,
    });
  }
}

export const unitController = new UnitController();
