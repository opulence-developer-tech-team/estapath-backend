import { Response } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { utils } from "../utils";
import { dailyListService } from "./service";
import { IDailyListQuery } from "./interface";

class DailyListController {
  public async list(req: CustomRequest, res: Response) {
    const query = utils.input<IDailyListQuery>(res, RequestSource.Query);
    const data = await dailyListService.list(req.user!, req.organization!, query);
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Daily list fetched successfully.", data });
  }
}

export const dailyListController = new DailyListController();
