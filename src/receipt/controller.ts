import { Response } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { ledgerActor } from "../ledger/actor";
import { receiptService } from "./service";
import { IReadReceiptBody } from "./interface";

class ReceiptController {
  public async read(req: CustomRequest, res: Response) {
    const body: IReadReceiptBody = req.body;
    const data = await receiptService.read(req.user!, ledgerActor(req), req.organization!, body);
    const description = data.isReceipt ? "Receipt read. Check the details before recording it." : "This doesn't look like a payment receipt.";
    return utils.customResponse({ status: 201, res, message: MessageResponse.Success, description, data });
  }
}

export const receiptController = new ReceiptController();
