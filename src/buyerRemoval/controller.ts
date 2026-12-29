import { Response } from "express";
import { utils } from "../utils";
import { MessageResponse, RequestSource } from "../utils/enum";
import { CustomRequest, IQueryId } from "../utils/interface";
import { IRemoveBuyerInput } from "./interface";
import { buyerRemovalService } from "./service";

const ok = (res: Response, status: number, description: string, data: unknown) => utils.customResponse({ status, res, message: MessageResponse.Success, description, data });

class BuyerRemovalController {
  // What would happen, what stands in the way, and what must be kept.
  public async preview(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    return ok(res, 200, "Ready to look at.", await buyerRemovalService.preview(req.organization!, id));
  }

  public async remove(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IRemoveBuyerInput = req.body;
    const removal = await buyerRemovalService.remove(req.user!, req.organization!, id, input);
    return ok(res, 201, "Their personal details were removed.", { removal: { id: String(removal._id), buyerId: String(removal.buyerId), keepUntil: removal.eraseAt } });
  }
}

export const buyerRemovalController = new BuyerRemovalController();
