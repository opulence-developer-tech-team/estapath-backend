import { Response } from "express";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { AppError, duplicateAs409 } from "../utils/error";
import { utils } from "../utils";
import { transactionUtil } from "../utils/transaction";
import { marketConfig } from "../config/market";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { IOrganization } from "../organization/interface";
import { estateService } from "./service";
import { estateSummaryService } from "./summary";
import { EstateStatus } from "./enum";
import { IEstateInput, IListEstatesQuery } from "./interface";

// Empty strings from the form are stored as "not set".
const clean = (input: IEstateInput): IEstateInput => ({
  name: input.name,
  description: input.description || undefined,
  location: Object.fromEntries(Object.entries(input.location ?? {}).filter(([, value]) => value)),
});

const NAME_TAKEN = "You already have an estate with this name.";

const checkRegion = (organization: IOrganization, input: IEstateInput) => {
  const regions = marketConfig.get(organization.country)?.regions ?? [];
  if (input.location.region && regions.length && !regions.includes(input.location.region)) {
    throw new AppError(400, "Please choose a state or region from the list.");
  }
};

class EstateController {
  public async list(req: CustomRequest, res: Response) {
    const query = utils.input<IListEstatesQuery>(res, RequestSource.Query);
    const estates = await estateService.list(query);
    const summaries = await estateSummaryService.forEstates(estates, marketConfig.buyerQuestions(req.organization!.country));

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Estates fetched successfully.",
      data: {
        estates: estates.map((estate) => estateService.toPublic(estate, summaries.get(String(estate._id)))),
      },
    });
  }

  public async get(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const estate = await estateService.findById(id);
    if (!estate) throw new AppError(404, "Estate not found.");
    const summaries = await estateSummaryService.forEstates([estate], marketConfig.buyerQuestions(req.organization!.country));

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Estate fetched successfully.",
      data: {
        estate: estateService.toPublic(estate, summaries.get(String(estate._id))),
      },
    });
  }

  public async create(req: CustomRequest, res: Response) {
    const input = clean(req.body);
    checkRegion(req.organization!, input);
    if (await estateService.nameTaken(input.name)) throw new AppError(409, NAME_TAKEN);

    const estate = await transactionUtil
      .run(async (session) => {
        const created = await estateService.createEstate({ ...input, createdBy: req.userId! }, session);
        await auditEventService.record(
          {
            action: AuditAction.EstateCreated,
            entity: AuditEntity.Estate,
            entityId: created._id,
            details: { name: created.name },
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
      description: "Estate created.",
      data: { estate: estateService.toPublic(estate) },
    });
  }

  public async update(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input = clean(req.body);
    checkRegion(req.organization!, input);

    const estate = await transactionUtil
      .run(async (session) => {
        const existing = await estateService.findById(id, session);
        if (!existing) throw new AppError(404, "Estate not found.");
        if (await estateService.nameTaken(input.name, existing._id, session)) throw new AppError(409, NAME_TAKEN);
        const before = existing.name;
        await estateService.update(existing, input, session);
        await auditEventService.record(
          {
            action: AuditAction.EstateUpdated,
            entity: AuditEntity.Estate,
            entityId: existing._id,
            details: {
              name: existing.name,
              ...(before !== existing.name && { previousName: before }),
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
      description: "Estate saved.",
      data: { estate: estateService.toPublic(estate) },
    });
  }

  public async archive(_req: CustomRequest, res: Response) {
    return this.changeStatus(res, EstateStatus.Archived, AuditAction.EstateArchived, "Estate archived.");
  }

  public async restore(_req: CustomRequest, res: Response) {
    return this.changeStatus(res, EstateStatus.Active, AuditAction.EstateRestored, "Estate restored.");
  }

  private async changeStatus(res: Response, status: EstateStatus, action: AuditAction, description: string) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);

    const estate = await transactionUtil.run(async (session) => {
      const existing = await estateService.findById(id, session);
      if (!existing) throw new AppError(404, "Estate not found.");
      if (existing.status === status) return existing;
      await estateService.setStatus(existing, status, session);
      await auditEventService.record(
        {
          action,
          entity: AuditEntity.Estate,
          entityId: existing._id,
          details: { name: existing.name },
        },
        session
      );
      return existing;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description,
      data: { estate: estateService.toPublic(estate) },
    });
  }
}

export const estateController = new EstateController();
