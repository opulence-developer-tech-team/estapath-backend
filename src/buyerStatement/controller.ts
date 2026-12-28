import { Response } from "express";
import { utils } from "../utils";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { sendPdf } from "../utils/pdf";
import { IStatementFileParams, IStatementQuery } from "./interface";
import { buyerStatementService } from "./service";

const ok = (res: Response, status: number, description: string, data: unknown) => utils.customResponse({ status, res, message: MessageResponse.Success, description, data });

class BuyerStatementController {
  public async read(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { asOf } = utils.input<IStatementQuery>(res, RequestSource.Query);
    return ok(res, 200, "Statement worked out.", { statement: await buyerStatementService.read(req.user!, req.organization!, id, asOf) });
  }

  public async make(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { asOf }: IStatementQuery = req.body ?? {};
    return ok(res, 201, "The statement is ready.", { statement: await buyerStatementService.make(req.user!, req.organization!, id, asOf) });
  }

  public async file(req: CustomRequest, res: Response) {
    const { id, statementId } = utils.input<IStatementFileParams>(res, RequestSource.Params);
    const { asOf, bytes } = await buyerStatementService.file(req.user!, req.organization!, id, statementId);
    return sendPdf(res, `Statement ${asOf}.pdf`, bytes);
  }
}

export const buyerStatementController = new BuyerStatementController();
