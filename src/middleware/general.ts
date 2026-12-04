import crypto from "crypto";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { NextFunction, Request, Response } from "express";
import config from "../config";
import { ContextScope, MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { requestContext } from "../utils/requestContext";

const tooManyRequests = (_req: Request, res: Response) =>
  utils.customResponse({
    status: 429,
    res,
    message: MessageResponse.Error,
    description: "Too many requests. Please slow down and try again shortly.",
    data: null,
  });

const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"];

export default class GeneralMiddleware {
  // The API serves JSON only, so its pages may load nothing and be framed
  // by no one. HSTS is sent in production over HTTPS (one year, with
  // subdomains); a production-mode run on http://localhost sends none, so
  // it can't pin a developer's browser to HTTPS for localhost.
  static Helmet = helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] },
    },
    crossOriginResourcePolicy: { policy: "same-site" },
    xFrameOptions: { action: "deny" },
    strictTransportSecurity: config.app.hsts ? { maxAge: 31_536_000, includeSubDomains: true } : false,
  });

  static RateLimiting = rateLimit({
    windowMs: 60 * 1000,
    limit: config.rateLimit.globalPerMinute,
    handler: tooManyRequests,
    standardHeaders: true,
    legacyHeaders: false,
  });

  // Sign-up, login, codes and password reset: per IP, much stricter.
  static AuthRateLimiting = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.rateLimit.authPer15Minutes,
    handler: tooManyRequests,
    standardHeaders: true,
    legacyHeaders: false,
  });

  // Every request runs inside its own context (07 §1a); the auth middleware
  // adds the organisation to it.
  static RequestContext = (req: Request, res: Response, next: NextFunction) => {
    const requestId = crypto.randomUUID();
    res.setHeader("X-Request-Id", requestId);
    requestContext.run({ requestId, scope: ContextScope.Organization }, () => next());
  };

  // Cookies are SameSite=Lax; writes must also come from the web app's own
  // origin (as conversion-tool's proxy does). Requests without an Origin
  // header are not from a browser page and carry no cookies.
  static SameOrigin = (req: Request, res: Response, next: NextFunction) => {
    if (SAFE_METHODS.includes(req.method)) return next();

    const origin = req.get("origin");
    const fetchSite = req.get("sec-fetch-site");
    const allowedOrigin = origin ? config.app.corsOrigins.includes(origin) : fetchSite !== "cross-site";

    if (!allowedOrigin) {
      return utils.customResponse({
        status: 403,
        res,
        message: MessageResponse.Error,
        description: "Requests must come from the Estapath app.",
        data: null,
      });
    }
    next();
  };

  /**
   * Global 405 Method Not Allowed Handler
   * Scans the router stack to identify valid methods for the requested path.
   */
  static MethodNotAllowed = (req: Request, res: Response, next: NextFunction) => {
    const supportedMethods = utils.getSupportedMethods(req.app, req.path);

    if (supportedMethods.length > 0) {
      res.set("Allow", supportedMethods.join(", "));
      return utils.customResponse({
        status: 405,
        res,
        message: MessageResponse.MethodNotAllowed,
        description: `The ${req.method} method is not supported for this resource. Supported methods: ${supportedMethods.join(", ")}`,
        data: null,
      });
    }

    next();
  };
}
