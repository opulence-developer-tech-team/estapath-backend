import { Response } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { collectionsService } from "./service";
import { COLLECTIONS_LIMITS } from "./constants";

class CollectionsController {
  public async summary(req: CustomRequest, res: Response) {
    const organization = req.organization!;
    const data = await collectionsService.summary(req.user!, organization.timezone, organization.currency, COLLECTIONS_LIMITS.overdueList);
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Collections fetched successfully.", data });
  }
}

export const collectionsController = new CollectionsController();
