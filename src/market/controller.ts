import { Request, Response } from "express";
import { utils } from "../utils";
import { MessageResponse } from "../utils/enum";
import { marketConfig } from "../config/market";

class MarketController {
  // Countries that can sign up (Q16): only those with a market file.
  public async listMarkets(_req: Request, res: Response) {
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Markets fetched successfully.",
      data: { markets: marketConfig.list() },
    });
  }
}

export const marketController = new MarketController();
