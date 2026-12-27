import http from "http";
import { AddressInfo } from "net";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app";
import GeneralMiddleware from "../../src/middleware/general";
import Logging from "../../src/utils/loggin";
import { authUtil } from "../../src/utils/auth";
import { PASSWORD } from "../helpers/api";

// Every request is logged when it starts and again when it ends, with the
// same request id, so a request the browser gave up on still leaves a line.
// Bodies, cookies, tokens, passwords and query strings are never logged.

let lines: string[] = [];

beforeEach(() => {
  lines = [];
  for (const level of ["info", "warn", "debug"] as const) {
    vi.spyOn(Logging, level).mockImplementation((message: unknown) => {
      lines.push(typeof message === "string" ? message : JSON.stringify(message));
    });
  }
});

afterEach(() => vi.restoreAllMocks());

const linesFor = (requestId: string) => lines.filter((line) => line.includes(requestId));

describe("request log", () => {
  it("logs a start line and an end line with the same request id, method, path, status and time", async () => {
    const res = await request(app).get("/api/v1/auth/me");
    const requestId = res.headers["x-request-id"] as string;
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);

    const own = linesFor(requestId);
    expect(own).toHaveLength(2);
    expect(own[0]).toBe(`[GET] /api/v1/auth/me - started - request: [${requestId}]`);
    expect(own[1]).toMatch(new RegExp(`^\\[GET\\] /api/v1/auth/me - status: \\[401\\] - duration: \\[\\d+ms\\] - request: \\[${requestId}\\]`));
  });

  it("never logs bodies, cookies, tokens, passwords or query strings", async () => {
    const secrets = {
      password: "Sup3r!SecretPassw0rd",
      cookie: "cookie-value-that-must-not-appear",
      token: "bearer-token-that-must-not-appear",
      query: "query-token-that-must-not-appear",
      email: "private.person@example.com",
    };
    const res = await request(app)
      .post(`/api/v1/auth/login?token=${secrets.query}`)
      .set("Cookie", `estapath_access=${secrets.cookie}`)
      .set("Authorization", `Bearer ${secrets.token}`)
      .set("Origin", "http://localhost:3000")
      .send({ email: secrets.email, password: secrets.password });
    const requestId = res.headers["x-request-id"] as string;

    const own = linesFor(requestId);
    expect(own).toHaveLength(2);
    expect(own[0]).toBe(`[POST] /api/v1/auth/login - started - request: [${requestId}]`);
    for (const line of lines) {
      for (const value of [...Object.values(secrets), PASSWORD, "mongodb://", "mongodb+srv://"]) expect(line).not.toContain(value);
    }
  });

  // Phase 7 Stage 1, security review: the emailed link's token is in the path.
  it("never logs an invitation link's token, and still logs ids", async () => {
    const token = authUtil.randomToken();
    const res = await request(app).get(`/api/v1/invitations/accept/${token}`);
    const own = linesFor(res.headers["x-request-id"] as string);
    expect(own[0]).toContain("[GET] /api/v1/invitations/accept/[hidden] - started");
    expect(lines.join("\n")).not.toContain(token);
    await request(app).get("/api/v1/payments/6b3117a26f6b2f0c08b19bbf");
    expect(lines.join("\n")).toContain("/api/v1/payments/6b3117a26f6b2f0c08b19bbf");
  });

  it("logs a request the client gave up on, with its time and no status", async () => {
    const small = express();
    small.use(GeneralMiddleware.RequestContext);
    small.use(GeneralMiddleware.RequestLogging);
    let release = () => {};
    small.get("/slow", (_req, res) => {
      release = () => res.end("late");
    });
    const server = http.createServer(small).listen(0);
    const { port } = server.address() as AddressInfo;

    const ended = new Promise<void>((resolve) => {
      const req = http.get({ port, path: "/slow" });
      req.on("error", () => resolve());
      setTimeout(() => req.destroy(), 200);
    });
    await ended;
    await vi.waitFor(() => expect(lines.some((line) => line.includes("closed before the answer was sent"))).toBe(true));
    release();
    server.close();

    const start = lines.find((line) => line.startsWith("[GET] /slow - started"));
    const requestId = start?.match(/request: \[([0-9a-f-]{36})\]/)?.[1];
    expect(requestId).toBeDefined();
    const own = linesFor(requestId!);
    expect(own).toHaveLength(2);
    expect(own[1]).toMatch(new RegExp(`^\\[GET\\] /slow - closed before the answer was sent - duration: \\[\\d+ms\\] - request: \\[${requestId}\\]$`));
  });
});
