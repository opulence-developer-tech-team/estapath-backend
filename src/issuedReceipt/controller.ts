import { Response } from "express";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { utils } from "../utils";
import { sendPdf } from "../utils/pdf";
import { IMakeReceiptBody } from "./interface";
import { issuedReceiptService } from "./service";

const ok = (res: Response, status: number, description: string, data: unknown) => utils.customResponse({ status, res, message: MessageResponse.Success, description, data });

class IssuedReceiptController {
  public async forPayment(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    return ok(res, 200, "Receipts fetched successfully.", await issuedReceiptService.forPayment(req.user!, req.organization!, id));
  }

  public async make(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { reason }: IMakeReceiptBody = req.body ?? {};
    return ok(res, 201, "The receipt is ready.", { receipt: await issuedReceiptService.make(req.user!, req.organization!, id, reason) });
  }

  public async get(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    return ok(res, 200, "Receipt fetched successfully.", { receipt: await issuedReceiptService.get(req.user!, id) });
  }

  public async told(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    await issuedReceiptService.told(req.user!, id);
    return ok(res, 201, "Saved. The buyer has been told.", null);
  }

  public async file(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { number, bytes } = await issuedReceiptService.file(req.user!, id);
    return sendPdf(res, `Payment receipt ${number}.pdf`, bytes);
  }
}

export const issuedReceiptController = new IssuedReceiptController();
