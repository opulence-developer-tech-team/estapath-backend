import express, { NextFunction, Request, Response, Express } from "express";
import cors from "cors";
import compression from "compression";
import cookieParser from "cookie-parser";

import config, { AppEnvironment } from "./config";
import Logging from "./utils/loggin";
import { MessageResponse } from "./utils/enum";
import { AppError, AppendOnlyViolationError, TenantViolationError, isDatabaseUnavailable, isDuplicateKeyError } from "./utils/error";
import { utils } from "./utils";
import GeneralMiddleware from "./middleware/general";
import { AuthRouter } from "./auth/router";
import { GOOGLE_PATHS } from "./googleSignIn/constants";
import { googleReturnIsAPage } from "./googleSignIn/middleware";
import { GoogleSignInRouter } from "./googleSignIn/router";
import { MarketRouter } from "./market/router";
import { HealthRouter } from "./health/router";
import { OrganizationRouter } from "./organization/router";
import { UserRouter } from "./user/router";
import { InvitationRouter } from "./invitation/router";
import { SupportAccessRouter } from "./supportAccess/router";
import { AuditEventRouter } from "./auditEvent/router";
import { PlatformAdminRouter } from "./platformAdmin/router";
import { EstateRouter } from "./estate/router";
import { UnitRouter } from "./unit/router";
import { PaymentPlanRouter } from "./paymentPlan/router";
import { PropertyInfoRouter } from "./propertyInfo/router";
import { BuyerRemovalRouter } from "./buyerRemoval/router";
import { BuyerRouter } from "./buyer/router";
import { CampaignRouter } from "./campaign/router";
import { InspectionRouter } from "./inspection/router";
import { InspectionDayRouter } from "./inspectionDay/router";
import { ExportRouter } from "./export/router";
import { DashboardRouter } from "./dashboard/router";
import { SetupRouter } from "./setup/router";
import { DailyListRouter } from "./dailyList/router";
import { MetricsRouter } from "./metrics/router";
import { SearchRouter } from "./search/router";
import { CollectionsRouter } from "./collections/router";
import { SaleRouter } from "./sale/router";
import { PaymentRouter } from "./payment/router";
import { StoredFileRouter } from "./storedFile/router";
import { BuyerStatementRouter } from "./buyerStatement/router";
import { IssuedReceiptRouter, PaymentReceiptsRouter } from "./issuedReceipt/router";
import { ReceiptRouter } from "./receipt/router";
import { AiRouter } from "./ai/router";
import { EstatePhotoRouter } from "./estatePhoto/router";
import { ImportRouter } from "./importBatch/router";
import { ChatImportRouter } from "./chatImport/router";
import { PublicEstatePageRouter } from "./estatePage/router";
import { RedirectRouter } from "./trackedLink/router";
import { TestSupportRouter } from "./testSupport/router";
import TestSupportMiddleware from "./testSupport/middleware";
import { loggablePath } from "./utils/loggablePath";

const app: Express = express();

/**
 * Express Application Configuration
 * Decoupled from server listening logic for better testability and scalability.
 */
app.set("trust proxy", 1);

// Middleware
app.use(compression());
app.use(GeneralMiddleware.Helmet);
app.use(GeneralMiddleware.RequestContext);
app.use(GeneralMiddleware.RateLimiting);

// Only the web app's own origins get CORS headers; any other origin gets
// none at all (not even Allow-Credentials).
app.use(
  cors((req, callback) => {
    const origin = req.headers.origin;
    const allowed = Boolean(origin && config.app.corsOrigins.includes(origin));
    // Content-Disposition carries a download's file name (CSV exports).
    callback(null, { origin: allowed ? origin : false, credentials: allowed, exposedHeaders: allowed ? ["Content-Disposition"] : [] });
  })
);

app.use(GeneralMiddleware.SameOrigin);
app.use(cookieParser());

app.use(
  express.json({
    limit: "1mb",
    verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

// Global middleware to catch malformed JSON
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (err instanceof SyntaxError && "status" in err && err.status === 400 && "body" in err) {
    Logging.error(`Malformed JSON request: ${err.message}`);
    return utils.customResponse({
      status: 400,
      res,
      message: MessageResponse.Error,
      description: "Malformed JSON: Please check your request formatting (e.g., missing quotes or commas)",
      data: null,
    });
  }
  next(err);
});

app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Request logging: a line when each request starts and one when it ends
// (GeneralMiddleware.RequestLogging).
app.use(GeneralMiddleware.RequestLogging);

// End-to-end tests make the web server's calls fail on purpose (doc 10
// §8.11); never in production (config refuses the test outbox there).
if (config.testSupport.outboxEnabled) {
  app.use(TestSupportMiddleware.serverFaults);
}

// Routes
// The health check reports the database itself; every other route needs it.
app.use("/api/v1/health", HealthRouter);
app.use(GOOGLE_PATHS.return, googleReturnIsAPage);
app.use(GeneralMiddleware.DatabaseReady);
app.use("/api/v1/markets", MarketRouter);
app.use("/api/v1/auth/google", GoogleSignInRouter);
app.use("/api/v1/auth", AuthRouter);
app.use("/api/v1/organizations", OrganizationRouter);
app.use("/api/v1/users", UserRouter);
app.use("/api/v1/invitations", InvitationRouter);
app.use("/api/v1/support-access", SupportAccessRouter);
app.use("/api/v1/audit-events", AuditEventRouter);
app.use("/api/v1/platform-admin", PlatformAdminRouter);
app.use("/api/v1/estates", EstateRouter);
app.use("/api/v1/units", UnitRouter);
app.use("/api/v1/imports", ImportRouter);
app.use("/api/v1/chat-imports", ChatImportRouter);
app.use("/api/v1/payment-plans", PaymentPlanRouter);
app.use("/api/v1/property-info", PropertyInfoRouter);
// Before the buyers' own routes, which would read the session a second time.
app.use("/api/v1/buyers", BuyerStatementRouter);
app.use("/api/v1/buyers", BuyerRouter);
app.use("/api/v1/buyer-removals", BuyerRemovalRouter);
app.use("/api/v1/campaigns", CampaignRouter);
app.use("/api/v1/inspections", InspectionRouter);
app.use("/api/v1/inspection-days", InspectionDayRouter);
app.use("/api/v1/exports", ExportRouter);
app.use("/api/v1/dashboard", DashboardRouter);
app.use("/api/v1/setup", SetupRouter);
app.use("/api/v1/daily-list", DailyListRouter);
app.use("/api/v1/metrics", MetricsRouter);
app.use("/api/v1/search", SearchRouter);
app.use("/api/v1/collections", CollectionsRouter);
app.use("/api/v1/sales", SaleRouter);
app.use("/api/v1/payments", PaymentReceiptsRouter);
app.use("/api/v1/payments", PaymentRouter);
app.use("/api/v1/issued-receipts", IssuedReceiptRouter);
app.use("/api/v1/files", StoredFileRouter);
app.use("/api/v1/receipts", ReceiptRouter);
app.use("/api/v1/ai", AiRouter);
app.use("/api/v1/estate-photos", EstatePhotoRouter);
app.use("/api/v1/public/estate-pages", PublicEstatePageRouter);
// The short links: SHORT_LINK_URL's path ("/l" here, "/" on go.<domain>).
app.use(new URL(config.app.shortLinkUrl).pathname.replace(/\/$/, "") || "/", RedirectRouter);

// End-to-end tests read emailed codes from here; never in production (config).
if (config.testSupport.outboxEnabled) {
  app.use("/api/v1/test-support", TestSupportRouter);
}

// 405 Handler (Method Not Allowed)
app.use(GeneralMiddleware.MethodNotAllowed);

// 404 Handler
app.use((_req: Request, res: Response) => {
  return utils.customResponse({
    status: 404,
    res,
    message: MessageResponse.Error,
    description: "Url not found 😟",
    data: null,
  });
});

/**
 * Global Error Handler
 * Never exposes internal stack traces to the client in production.
 */
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof AppError) {
    return utils.customResponse({
      status: err.status,
      res,
      message: err.messageResponse,
      description: err.description,
      data: err.data,
    });
  }

  // The database dropped mid-request or can't be reached: 503, quickly.
  if (isDatabaseUnavailable(err)) {
    Logging.warn(`Database unavailable: ${err.name} [${req.method} ${loggablePath(req.originalUrl)}]`);
    return GeneralMiddleware.unavailable(res);
  }

  // Our own bugs: logged loudly, generic to the client.
  if (err instanceof TenantViolationError || err instanceof AppendOnlyViolationError) {
    Logging.error(`${err.name}: ${err.message} [${req.method} ${loggablePath(req.originalUrl)}]`);
    return utils.customResponse({
      status: 500,
      res,
      message: MessageResponse.Error,
      description: "Internal Server Error",
      data: null,
    });
  }

  // MongoDB's own message for a duplicate holds the value: an email, a Google id.
  const isDuplicate = isDuplicateKeyError(err);
  Logging.error(`Error occurred: ${isDuplicate ? `duplicate ${Object.keys(err.keyPattern ?? {}).join(", ")} [${req.method} ${loggablePath(req.originalUrl)}]` : err.message}`);

  if (config.app.env !== AppEnvironment.PRODUCTION && !isDuplicate) {
    Logging.error(`Error stack: ${err.stack}`);
  }

  // Check for MongoDB duplicate key error (E11000)
  if (isDuplicate) {
    return utils.customResponse({
      status: 409,
      res,
      message: MessageResponse.Error,
      description: "This entry already exists.",
      data: null,
    });
  }

  return utils.customResponse({
    status: err.status ?? 500,
    res,
    message: MessageResponse.Error,
    description: config.app.env === AppEnvironment.PRODUCTION ? "Internal Server Error" : err.message || "Internal Server Error",
    data: null,
  });
});

export default app;
