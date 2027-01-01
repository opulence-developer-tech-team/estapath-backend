import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app";
import { CookieName } from "../../src/utils/enum";
import { SessionPrincipalType } from "../../src/session/enum";
import { signUpVerified } from "../helpers/api";
import { PRODUCTION_FILES } from "../helpers/productionEnv";

// P1-SEC: CORS, the same-origin check on writes, and cookie flags.

const APP_ORIGIN = "http://localhost:3000";
const EVIL_ORIGIN = "https://evil.example";

describe("CORS: other origins get nothing", () => {
  it("answers the app's own origin with CORS headers", async () => {
    const res = await request(app).get("/api/v1/health").set("Origin", APP_ORIGIN);
    expect(res.headers["access-control-allow-origin"]).toBe(APP_ORIGIN);
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
    // The app reads a download's file name (CSV exports), nothing else extra.
    expect(res.headers["access-control-expose-headers"]).toBe("Content-Disposition");
  });

  it("gives another origin no CORS headers, on a read or a preflight", async () => {
    const read = await request(app).get("/api/v1/health").set("Origin", EVIL_ORIGIN);
    expect(read.headers["access-control-allow-origin"]).toBeUndefined();
    expect(read.headers["access-control-allow-credentials"]).toBeUndefined();
    expect(read.headers["access-control-expose-headers"]).toBeUndefined();

    const preflight = await request(app)
      .options("/api/v1/organizations/current")
      .set("Origin", EVIL_ORIGIN)
      .set("Access-Control-Request-Method", "PATCH");
    expect(preflight.headers["access-control-allow-origin"]).toBeUndefined();
    expect(preflight.headers["access-control-allow-methods"]).toBeUndefined();
  });

  it("refuses a write from another origin, even with the user's cookies", async () => {
    const owner = await signUpVerified();
    const fromEvil = await owner.agent
      .patch("/api/v1/organizations/current")
      .set("Origin", EVIL_ORIGIN)
      .send({ name: "Taken over" });
    expect(fromEvil.status).toBe(403);
    expect(fromEvil.headers["access-control-allow-origin"]).toBeUndefined();

    // A browser that hides the Origin still says the request is cross-site.
    const crossSite = await owner.agent
      .patch("/api/v1/organizations/current")
      .set("Sec-Fetch-Site", "cross-site")
      .send({ name: "Taken over" });
    expect(crossSite.status).toBe(403);

    // Every other write route is refused the same way.
    for (const [method, path] of [
      ["post", "/api/v1/invitations"],
      ["post", "/api/v1/auth/logout-everywhere"],
      ["post", "/api/v1/support-access/grants"],
      ["post", "/api/v1/auth/login"],
    ] as const) {
      expect((await owner.agent[method](path).set("Origin", EVIL_ORIGIN).send({})).status).toBe(403);
    }

    const me = await owner.agent.get("/api/v1/auth/me");
    expect(me.body.data.organization.name).toBe(owner.organization.name);
  });
});

describe("API security headers", () => {
  it("sends a deny-all CSP, nosniff, no framing, and no HSTS outside production", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.headers["content-security-policy"]).toBe("default-src 'none';frame-ancestors 'none';base-uri 'none';form-action 'none'");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["strict-transport-security"]).toBeUndefined();
  });
});

// Loads modules as production would, without reading any .env.
const asProduction = (apiUrl: string) => {
  vi.resetModules();
  vi.doMock("dotenv", () => ({ default: { config: () => ({}) } }));
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("API_URL", apiUrl);
  // A real address takes the whole set of real settings: logged emails and
  // the fake AI are for a run whose app and API are both on localhost (19 §D7).
  const local = apiUrl.startsWith("http://localhost");
  vi.stubEnv("APP_URL", local ? "http://localhost:3000" : "https://app.estapath.example");
  vi.stubEnv("ANTHROPIC_API_KEY", local ? "" : "test-only");
  vi.stubEnv("COOKIE_DOMAIN", ".estapath.example");
  vi.stubEnv("COOKIE_SECURE", "");
  vi.stubEnv("MAIL_TRANSPORT", local ? "log" : "gmail");
  vi.stubEnv("ENABLE_TEST_OUTBOX", "false");
  for (const [name, value] of Object.entries(PRODUCTION_FILES)) vi.stubEnv(name, value);
};

const resetProduction = () => {
  vi.unstubAllEnvs();
  vi.doUnmock("dotenv");
  vi.resetModules();
};

describe("HSTS in production", () => {
  afterEach(resetProduction);

  const hstsFor = async (apiUrl: string) => {
    asProduction(apiUrl);
    const GeneralMiddleware = (await import("../../src/middleware/general")).default;
    const server = express();
    server.use(GeneralMiddleware.Helmet);
    server.get("/", (_req, res) => res.end());
    return (await request(server).get("/")).headers["strict-transport-security"];
  };

  it("is on for one year with subdomains over HTTPS", async () => {
    expect(await hstsFor("https://api.estapath.example")).toBe("max-age=31536000; includeSubDomains");
  });

  it("is off for a production-mode run on http://localhost", async () => {
    expect(await hstsFor("http://localhost:4000")).toBeUndefined();
  });
});

describe("cookies in production", () => {
  afterEach(resetProduction);

  const productionCookies = async (principalType: SessionPrincipalType) => {
    asProduction("https://api.estapath.example");
    const { authUtil } = await import("../../src/utils/auth");

    const server = express();
    server.get("/", (_req, res) => {
      authUtil.setSessionCookies(res, principalType, { accessToken: "access", refreshToken: "refresh" });
      res.end();
    });
    const res = await request(server).get("/");
    return (res.headers["set-cookie"] as unknown as string[]).map((cookie) => ({
      name: cookie.split("=")[0],
      flags: cookie.split(";").map((part) => part.trim().toLowerCase()),
    }));
  };

  it.each([
    [SessionPrincipalType.User, CookieName.SessionHint],
    [SessionPrincipalType.PlatformAdmin, CookieName.PlatformSessionHint],
  ])("%s cookies are Secure, SameSite=Lax, on COOKIE_DOMAIN, and HttpOnly except the hint", async (principalType, hint) => {
    const cookies = await productionCookies(principalType);
    expect(cookies).toHaveLength(3);
    for (const cookie of cookies) {
      expect(cookie.flags).toContain("secure");
      expect(cookie.flags).toContain("samesite=lax");
      expect(cookie.flags).toContain("domain=.estapath.example");
      expect(cookie.flags.includes("httponly")).toBe(cookie.name !== hint);
    }
  });
});
