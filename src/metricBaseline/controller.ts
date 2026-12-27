import { Response } from "express";
import { utils } from "../utils";
import { MessageResponse, RequestSource } from "../utils/enum";
import { CustomRequest } from "../utils/interface";
import { IBaselineParams, IBaselineQuery, ISaveBaselineInput } from "./interface";
import { metricBaselineService } from "./service";

class MetricBaselineController {
  public async list(req: CustomRequest, res: Response) {
    const { userId } = utils.input<IBaselineQuery>(res, RequestSource.Query);
    const data = await metricBaselineService.list(req.organization!, userId);
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Earlier figures fetched successfully.", data });
  }

  public async save(req: CustomRequest, res: Response) {
    const { month } = utils.input<IBaselineParams>(res, RequestSource.Params);
    const body: ISaveBaselineInput = req.body;
    const baseline = await metricBaselineService.save(req.organization!, req.user!._id, month, body);
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Earlier figures saved.", data: { baseline } });
  }
}

export const metricBaselineController = new MetricBaselineController();
