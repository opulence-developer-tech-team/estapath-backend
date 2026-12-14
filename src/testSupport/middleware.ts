import { NextFunction, Request, Response } from "express";
import { utils } from "../utils";
import { MessageResponse } from "../utils/enum";
import { CallerAgent } from "./enum";
import { serverFaultService } from "./service";

// Doc 10 §8.11, mounted only with the test outbox (never in production):
// the web server's GETs to a path an end-to-end test named fail with a
// status, wait first, or lose their connection. A browser's calls never do.
export default class TestSupportMiddleware {
  static serverFaults = (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" || req.get("user-agent") !== CallerAgent.WebServer) return next();
    const fault = serverFaultService.take(req.path);
    if (!fault) return next();
    if (fault.drop) {
      req.socket.destroy();
      return;
    }
    if (fault.delayMs) {
      setTimeout(next, fault.delayMs);
      return;
    }
    return utils.customResponse({ status: fault.status!, res, message: MessageResponse.Error, description: "Test fault.", data: null });
  };
}
