import { Request, Response } from "express";
import { utils } from "../utils";
import { MessageResponse } from "../utils/enum";
import { healthService } from "./service";
import { ServiceHealth } from "./enum";

class HealthController {
  public async check(_req: Request, res: Response) {
    const report = await healthService.report();
    const healthy = report.status === ServiceHealth.Up;

    return utils.customResponse({
      status: healthy ? 200 : 503,
      res,
      message: healthy ? MessageResponse.Success : MessageResponse.Error,
      description: healthy ? "All systems up." : "A required service is down.",
      data: report,
    });
  }
}

export const healthController = new HealthController();
