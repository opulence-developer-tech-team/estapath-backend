import { Response } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { utils } from "../utils";
import { IPeriodQuery, IRowsQuery } from "./interface";
import { metricsService } from "./service";

const DONE = "Figures fetched successfully.";

class MetricsController {
  public async sales(req: CustomRequest, res: Response) {
    const data = await metricsService.sales(req.user!, req.organization!, utils.input<IPeriodQuery>(res, RequestSource.Query));
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: DONE, data });
  }

  public async collections(req: CustomRequest, res: Response) {
    const data = await metricsService.collections(req.user!, req.organization!, utils.input<IPeriodQuery>(res, RequestSource.Query));
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: DONE, data });
  }

  public async reps(req: CustomRequest, res: Response) {
    const data = await metricsService.reps(req.organization!, utils.input<IPeriodQuery>(res, RequestSource.Query));
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: DONE, data });
  }

  public async sources(req: CustomRequest, res: Response) {
    const data = await metricsService.sources(req.organization!, utils.input<IPeriodQuery>(res, RequestSource.Query));
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: DONE, data });
  }

  public async ai(req: CustomRequest, res: Response) {
    const data = await metricsService.ai(req.organization!, utils.input<IPeriodQuery>(res, RequestSource.Query));
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: DONE, data });
  }

  public async rows(req: CustomRequest, res: Response) {
    const data = await metricsService.rows(req.user!, req.organization!, utils.input<IRowsQuery>(res, RequestSource.Query));
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: DONE, data });
  }
}

export const metricsController = new MetricsController();
