import { NextFunction, Request, Response } from "express";
import Crypto from "crypto";
import { CustomHttpResponse, IValidatedInput } from "./interface";
import { RequestSource } from "./enum";

class Utils {
  // Middleware function to wrap controllers with try-catch. A controller
  // only runs after its route's validator (commonValidator.validate): a
  // route without one is a bug, refused here and by tests/api/input.test.ts.
  public wrapAsync(fn: Function) {
    return (req: Request, res: Response, next: NextFunction) => {
      if (!res.locals.input) {
        return next(new Error(`${req.method} ${req.baseUrl}${req.route?.path ?? ""} has no validator.`));
      }
      Promise.resolve(fn(req, res, next)).catch(next);
    };
  }

  // The validated query or params (or body) of this request.
  public input<T>(res: Response, source: RequestSource): T {
    return (res.locals.input as IValidatedInput)[source] as T;
  }

  public customResponse({ res, status, message, description, data }: CustomHttpResponse) {
    return res.status(status).json({
      message,
      description,
      data,
    });
  }

  // Six digits for every email code (deviation D4).
  public generateOtp = (digits: number = 6): string => {
    return Array.from({ length: digits }, () => Crypto.randomInt(0, 10)).join("");
  };

  // User text inside a MongoDB $regex matches literally ("a.b" is not "a?b").
  public escapeRegex(value: string) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  public addMinutes(date: Date, minutes: number) {
    return new Date(date.getTime() + minutes * 60 * 1000);
  }

  public addHours(date: Date, hours: number) {
    return this.addMinutes(date, hours * 60);
  }

  public addDays(date: Date, days: number) {
    return this.addHours(date, days * 24);
  }

  // Seconds until a cooldown that started at `since` ends (0 when over).
  // On performance.now()'s clock.
  public async waitUntil(at: number) {
    const left = at - performance.now();
    if (left > 0) await new Promise((resolve) => setTimeout(resolve, left));
  }

  public secondsUntil(since: Date | undefined | null, cooldownSeconds: number): number {
    if (!since) return 0;
    const remainingMs = since.getTime() + cooldownSeconds * 1000 - Date.now();
    return Math.max(0, Math.ceil(remainingMs / 1000));
  }

  /**
   * Finds the methods registered for a URL, for the 405 handler. Express 5
   * layers can match a path themselves, so nested routers are walked by
   * matching each layer against the remaining path.
   */
  public getSupportedMethods(app: any, targetUrl: string): string[] {
    const methods: Set<string> = new Set();
    const cleanTargetUrl = targetUrl.split("?")[0].replace(/\/+$/, "") || "/";

    const scan = (stack: any[], path: string) => {
      if (!stack) return;

      stack.forEach((layer: any) => {
        if (typeof layer.match !== "function" || !layer.match(path)) return;

        if (layer.route) {
          Object.keys(layer.route.methods).forEach((method) => {
            if (method !== "_all") methods.add(method.toUpperCase());
          });
        } else if (layer.handle?.stack) {
          // Nested router (e.g. app.use('/api/v1/auth', AuthRouter)).
          const rest = path.slice((layer.path ?? "").length) || "/";
          scan(layer.handle.stack, rest);
        }
      });
    };

    scan(app.router?.stack ?? app._router?.stack, cleanTargetUrl);
    return Array.from(methods);
  }
}

export const utils = new Utils();
