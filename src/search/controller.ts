import { Response } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { utils } from "../utils";
import { searchService } from "./service";
import { ISearchQuery } from "./interface";

class SearchController {
  public async search(req: CustomRequest, res: Response) {
    const organization = req.organization!;
    const { q } = utils.input<ISearchQuery>(res, RequestSource.Query);
    const data = await searchService.search(req.user!, q, organization.country, organization.currency);
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Search results fetched successfully.", data });
  }
}

export const searchController = new SearchController();
