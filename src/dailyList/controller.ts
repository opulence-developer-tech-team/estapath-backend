import { Response } from "express";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { utils } from "../utils";
import { dailyListService } from "./service";
import { IDailyListQuery, IOpenRowQuery } from "./interface";

class DailyListController {
  public async list(req: CustomRequest, res: Response) {
    const query = utils.input<IDailyListQuery>(res, RequestSource.Query);
    const data = await dailyListService.list(req.user!, req.organization!, query);
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Daily list fetched successfully.", data });
  }

  public async open(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const query = utils.input<IOpenRowQuery>(res, RequestSource.Query);
    const data = await dailyListService.open(req.user!, req.organization!, id, query);
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Buyer fetched successfully.", data });
  }
}

export const dailyListController = new DailyListController();
