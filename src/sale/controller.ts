import { Response } from "express";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { utils } from "../utils";
import { ledgerService } from "../ledger/service";
import { ledgerActor } from "../ledger/actor";
import { ITermsInput } from "../ledger/interface";
import { saleService } from "./service";
import { IApplyUnappliedBody, ICancelSaleBody, ICreateSaleBody, IListSalesQuery, IPlanChangeBody, IReallocateBody, ISalePositionQuery, ISaleTermsBody } from "./interface";

// A plan's id, or the custom terms as the validator filled them in (name
// and frequency have defaults there).
const termsOf = (body: ISaleTermsBody) => ({ paymentPlanId: body.paymentPlanId, terms: body.terms as ITermsInput | undefined });

const ok = (res: Response, status: number, description: string, data: unknown) => utils.customResponse({ status, res, message: MessageResponse.Success, description, data });

class SaleController {
  public async list(req: CustomRequest, res: Response) {
    const { buyerId } = utils.input<IListSalesQuery>(res, RequestSource.Query);
    return ok(res, 200, "Sales fetched successfully.", await saleService.listForBuyer(req.user!, buyerId, req.organization!.timezone));
  }

  public async detail(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    return ok(res, 200, "Sale fetched successfully.", await saleService.detail(req.user!, id, req.organization!.timezone));
  }

  public async payments(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    return ok(res, 200, "Payments fetched successfully.", await saleService.payments(req.user!, id));
  }

  public async position(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { asOf, view } = utils.input<ISalePositionQuery>(res, RequestSource.Query);
    return ok(res, 200, "Position worked out.", await saleService.position(req.user!, id, asOf, view, req.organization!.timezone));
  }

  public async preview(req: CustomRequest, res: Response) {
    const body: ICreateSaleBody = req.body;
    const preview = await ledgerService.previewSale(ledgerActor(req), { ...body, ...termsOf(body) });
    return ok(res, 200, "Schedule worked out.", { preview });
  }

  public async create(req: CustomRequest, res: Response) {
    const body: ICreateSaleBody = req.body;
    const { sale, appliedMinor } = await ledgerService.createSale(ledgerActor(req), { ...body, ...termsOf(body) });
    const detail = await saleService.detail(req.user!, String(sale._id), req.organization!.timezone);
    return ok(res, 201, "Sale recorded.", { ...detail, appliedMinor });
  }

  public async planChangePreview(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const body: IPlanChangeBody = req.body;
    const preview = await ledgerService.previewPlanChange(ledgerActor(req), { saleId: id, priceMinor: body.priceMinor, firstDueDate: body.firstDueDate, reason: "", ...termsOf(body) });
    return ok(res, 200, "Schedule worked out.", { preview });
  }

  public async planChange(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const body: IPlanChangeBody = req.body;
    await ledgerService.changePlan(ledgerActor(req), { saleId: id, priceMinor: body.priceMinor, firstDueDate: body.firstDueDate, reason: body.reason!, ...termsOf(body) });
    return ok(res, 200, "Plan changed.", await saleService.detail(req.user!, id, req.organization!.timezone));
  }

  public async cancel(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const body: ICancelSaleBody = req.body;
    await ledgerService.cancelSale(ledgerActor(req), { saleId: id, ...body });
    return ok(res, 200, "Sale cancelled.", await saleService.detail(req.user!, id, req.organization!.timezone));
  }

  public async applyUnapplied(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const body: IApplyUnappliedBody = req.body;
    const { appliedMinor } = await ledgerService.applyUnapplied(ledgerActor(req), { saleId: id, expectedMinor: body.expectedMinor });
    const detail = await saleService.detail(req.user!, id, req.organization!.timezone);
    return ok(res, 200, "Unapplied money applied to the sale.", { ...detail, appliedMinor });
  }

  public async reallocate(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const body: IReallocateBody = req.body;
    await ledgerService.reallocate(ledgerActor(req), { saleId: id, ...body });
    return ok(res, 200, "Money moved.", await saleService.detail(req.user!, id, req.organization!.timezone));
  }
}

export const saleController = new SaleController();
