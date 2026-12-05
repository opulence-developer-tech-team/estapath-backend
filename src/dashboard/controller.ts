import { Response } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { dashboardService } from "./service";

class DashboardController {
  public async summary(req: CustomRequest, res: Response) {
    const data = await dashboardService.summary(req.user!, req.organization!.timezone, req.organization!.currency);
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Dashboard fetched successfully.", data });
  }
}

export const dashboardController = new DashboardController();
