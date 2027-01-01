import { Response } from "express";
import { ClientSession, Types } from "mongoose";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { AppError, duplicateAs409, isDuplicateKeyError, LockConflictError } from "../utils/error";
import { utils } from "../utils";
import { transactionUtil } from "../utils/transaction";
import { marketConfig } from "../config/market";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { IOrganization } from "../organization/interface";
import { estateService } from "../estate/service";
import { EstateStatus } from "../estate/enum";
import { NAMED_IN_ANSWER } from "./constants";
import { EDITABLE_STATUSES, unitService } from "./service";
import { houseLine, publicHouse } from "./house";
import { IChangePricesInput, ICreateManyUnitsInput, ICreateUnitInput, IListUnitsQuery, IUnit, IUnitInput, IUnitStatusInput } from "./interface";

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
  if (!EDITABLE_STATUSES.includes(unit.status)) throw new AppError(409, LOCKED);
};

// "A-1, A-2 and A-3", or the first ten "and 4 more".
const named = (labels: string[]) => {
  const sorted = [...labels].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const shown = sorted.slice(0, NAMED_IN_ANSWER);
  const more = sorted.length - shown.length;
  if (more) return `${shown.join(", ")} and ${more} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : shown[0];
};

const takenAnswer = (labels: string[]) => new AppError(409, `Nothing was saved. This estate already has ${named(labels)}.`);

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

  // Doc 19 §A4: all of them, or none. Each gets its own line in the log.
  public async createMany(req: CustomRequest, res: Response) {
    const body: ICreateManyUnitsInput = req.body;
    const inputs = body.units.map(unitInput);
    for (const input of inputs) checkSizeUnit(req.organization!, input);
    const labels = inputs.map((input) => input.label);

    await transactionUtil
      .run(async (session) => {
        const estate = await loadEstate(body.estateId, session);
        const taken = await unitService.labelsTaken(estate._id, labels, session);
        if (taken.length) throw takenAnswer(taken);
        const created = await unitService.createMany(inputs, { estateId: estate._id, currency: req.organization!.currency, createdBy: req.userId! }, session);
        await auditEventService.recordMany(
          created.map((unit) => ({
            action: AuditAction.UnitCreated,
            entity: AuditEntity.Unit,
            entityId: unit._id,
            details: { label: unit.label, estateId: String(estate._id), estateName: estate.name },
          })),
          session
        );
      })
      // Somebody else added one of them in the same moment: name it too.
      .catch(async (error: unknown) => {
        if (!isDuplicateKeyError(error)) throw error;
        const taken = await unitService.labelsTaken(new Types.ObjectId(body.estateId), labels);
        throw taken.length ? takenAnswer(taken) : new AppError(409, LABEL_TAKEN);
      });

    return utils.customResponse({
      status: 201,
      res,
      message: MessageResponse.Success,
      description: inputs.length === 1 ? "Unit added." : `${inputs.length} units added.`,
      data: { added: inputs.length },
    });
  }

  // Doc 19 §A4, correction 7: only the price, all or none, under the rules
  // of the single edit. A sale keeps its own price: nothing agreed changes.
  public async changePrices(req: CustomRequest, res: Response) {
    const { estateId, priceMinor, units: seen }: IChangePricesInput = req.body;
    const versionSeen = new Map(seen.map((unit) => [unit.id, new Date(unit.updatedAt).getTime()]));

    const changed = await transactionUtil.run(async (session) => {
      const estate = await loadEstate(estateId, session);
      const units = await unitService.findMany(estate._id, [...versionSeen.keys()], session);
      if (units.length !== versionSeen.size) throw new AppError(404, "Unit not found.");

      const sold = units.filter((unit) => !unit.isDeleted && !EDITABLE_STATUSES.includes(unit.status));
      const moved = units.filter((unit) => !sold.includes(unit) && (unit.isDeleted || unit.updatedAt.getTime() !== versionSeen.get(String(unit._id))));
      if (sold.length || moved.length) {
        const reasons = [
          sold.length && `Sold since you opened this list: ${named(sold.map((unit) => unit.label))}.`,
          moved.length && `Changed by somebody else: ${named(moved.map((unit) => unit.label))}.`,
        ].filter(Boolean);
        throw new AppError(409, `No price was changed. ${reasons.join(" ")} Look at the list again.`);
      }

      const toChange = units.filter((unit) => unit.priceMinor !== priceMinor);
      if (!toChange.length) throw new AppError(400, "That is already the price of every plot you chose.");
      const count = await unitService.setPrices(toChange.map((unit) => unit._id), priceMinor, session);
      if (count !== toChange.length) throw new LockConflictError("A plot changed while its price was being saved.");
      await auditEventService.recordMany(
        toChange.map((unit) => ({
          action: AuditAction.UnitUpdated,
          entity: AuditEntity.Unit,
          entityId: unit._id,
          details: { label: unit.label, estateId: String(estate._id), estateName: estate.name, previousPriceMinor: unit.priceMinor, priceMinor, currency: unit.currency },
        })),
        session
      );
      return count;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: changed === 1 ? "1 price changed." : `${changed} prices changed.`,
      data: { changed },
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
