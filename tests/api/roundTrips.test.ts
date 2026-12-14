import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import config from "../../src/config";
import { dbConnectOptions, watchCommands } from "../../src/config/db";
import Logging from "../../src/utils/loggin";
import { PASSWORD, latestEmail, login, newAgent, signUp, uniqueEmail } from "../helpers/api";

// P2-FIX: each database round trip costs the distance to the database
// (about 300 ms from Nigeria to a US cluster), so the sign-in path keeps
// its count low. These budgets are today's counts; raising one needs a
// reason.
const BUDGET = {
  // 14 December (A1): sign-up's Idempotency-Key, scoped to the email, is
  // claimed and its answer stored: two more.
  signUp: 9,
  verifyEmail: 6,
  login: 5,
  signedInRead: 1,
  logout: 3,
};

const lines: string[] = [];

// The query count the request log line reports for one request.
const queriesFor = (method: string, path: string) => {
  const line = [...lines].reverse().find((entry) => entry.startsWith(`[${method}] ${path} `));
  const count = line?.match(/db: \[(\d+) queries/)?.[1];
  if (count === undefined) throw new Error(`No db count logged for ${method} ${path}`);
  return Number(count);
};

describe("database round trips per request", () => {
  beforeAll(async () => {
    config.db.monitorCommands = true;
    await mongoose.disconnect();
    await mongoose.connect(config.db.uri, { ...dbConnectOptions(), monitorCommands: true });
    watchCommands();
    vi.spyOn(Logging, "info").mockImplementation((message: unknown) => {
      if (typeof message === "string") lines.push(message);
    });
  });

  afterAll(() => {
    config.db.monitorCommands = false;
    vi.restoreAllMocks();
  });

  it("sign-up, verify, sign-in, a signed-in read and sign-out stay within their budgets", async () => {
    const agent = newAgent();
    const email = uniqueEmail("trips");

    expect((await signUp(agent, { email })).status).toBe(201);
    expect(queriesFor("POST", "/api/v1/auth/sign-up")).toBeLessThanOrEqual(BUDGET.signUp);

    const { code } = (await latestEmail(email))!;
    expect((await agent.post("/api/v1/auth/verify-email").send({ email, otp: code })).status).toBe(200);
    expect(queriesFor("POST", "/api/v1/auth/verify-email")).toBeLessThanOrEqual(BUDGET.verifyEmail);

    // Every signed-in request loads the session, user and organisation in one.
    expect((await agent.get("/api/v1/auth/me")).status).toBe(200);
    expect(queriesFor("GET", "/api/v1/auth/me")).toBe(BUDGET.signedInRead);

    expect((await agent.post("/api/v1/auth/logout")).status).toBe(200);
    expect(queriesFor("POST", "/api/v1/auth/logout")).toBeLessThanOrEqual(BUDGET.logout);

    expect((await login(agent, email, PASSWORD)).status).toBe(200);
    expect(queriesFor("POST", "/api/v1/auth/login")).toBeLessThanOrEqual(BUDGET.login);
  });
});
