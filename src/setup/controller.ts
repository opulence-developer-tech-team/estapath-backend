import { Response } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { AppError } from "../utils/error";
import { IChangeSetupInput } from "./interface";
import { setupService } from "./service";

class SetupController {
  public async read(req: CustomRequest, res: Response) {
    const setup = await setupService.read(req.organization!, req.userId!);
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Setup fetched successfully.", data: { setup } });
  }

  public async change(req: CustomRequest, res: Response) {
    const body: IChangeSetupInput = req.body;
    if (!(await setupService.change(req.organization!._id, body))) throw new AppError(409, "Setting up is already finished.");
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Saved.", data: null });
  }
}

export const setupController = new SetupController();
