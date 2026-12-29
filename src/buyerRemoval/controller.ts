import { Response } from "express";
import { utils } from "../utils";
import { sendFile } from "../utils/sendFile";
import { MessageResponse, RequestSource } from "../utils/enum";
import { CustomRequest, IQueryId } from "../utils/interface";
import { IListRemovalsQuery, IRemoveBuyerInput } from "./interface";
import { removalRegistry } from "./registry";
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

  public async list(_req: CustomRequest, res: Response) {
    return ok(res, 200, "Removed buyers.", await removalRegistry.list(utils.input<IListRemovalsQuery>(res, RequestSource.Query)));
  }

  public async hidden(_req: CustomRequest, res: Response) {
    return ok(res, 200, "Hidden buyers.", await removalRegistry.hidden(utils.input<IListRemovalsQuery>(res, RequestSource.Query)));
  }

  public async gone(_req: CustomRequest, res: Response) {
    const { ids } = utils.input<{ ids: string }>(res, RequestSource.Query);
    return ok(res, 200, "Checked.", { buyerIds: await removalRegistry.goneAmong(ids.split(",")) });
  }

  // Never kept by a browser or a proxy.
  public async open(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const record = await removalRegistry.open(req.user!, id, req.body.reason);
    res.setHeader("Cache-Control", "private, no-store");
    return ok(res, 200, "Opened. This is in the activity log.", { record });
  }

  public async photo(req: CustomRequest, res: Response) {
    const { id, fileId } = utils.input<{ id: string; fileId: string }>(res, RequestSource.Params);
    const { mimeType, bytes } = await removalRegistry.photo(req.user!, id, fileId);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", "inline");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    return sendFile(res, mimeType, bytes);
  }
}

export const buyerRemovalController = new BuyerRemovalController();
