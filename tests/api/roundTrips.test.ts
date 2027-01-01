import mongoose from "mongoose";
import { Response } from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import config from "../../src/config";
import { dbConnectOptions, watchCommands } from "../../src/config/db";
import Logging from "../../src/utils/loggin";
import { PASSWORD, latestEmail, login, newAgent, signUp, signUpVerified, uniqueEmail } from "../helpers/api";

// P2-FIX: each database round trip costs the distance to the database
// (about 300 ms from Nigeria to a US cluster), so the sign-in path keeps
// its count low. These budgets are today's counts; raising one needs a
// reason.
const BUDGET = {
  // 14 December (A1): sign-up's Idempotency-Key, scoped to the email, is
  // claimed and its answer stored: two more.
  signUp: 9,
  // 6 → 7, 1 January 2027 (the security review, 19 §D9): is this email locked
  // by too many wrong codes? Read beside the code itself, so it adds no wait.
  verifyEmail: 7,
  login: 5,
  signedInRead: 1,
  logout: 3,
};

// First measured on 1 January 2027, when these routes changed. Raised the same
// day after the security review (19 §D9): every route that takes an emailed
// code reads whether the email is locked by wrong ones (+1, read beside the
// code) and counts a wrong one (+1); signing in to get a code is counted like
// any request for one (+2), so nobody can flood an inbox or guess for ever.
const PUBLIC_BUDGET: Record<string, number> = {
  "sign-up, a new email": 9,
  // The unfinished company, its person and its sessions go first: in the same
  // transaction, with a line in the platform's log.
  "sign-up, an unfinished one": 15,
  "sign-up, an account": 7,
  "login, an unfinished one": 5,
  "login, the password of a sign-up again": 6,
  "login, a wrong password": 3,
  "resend-otp, an unfinished one": 3,
  "resend-otp, an account": 4,
  "request-password-reset": 3,
  "reset-password, a wrong code": 4,
  "verify-email, a wrong code": 4,
  "verify-email, the code alone": 4,
  // One more than from the browser that signed up: the count of wrong passwords.
  "verify-email, with the password": 8,
  "verify-email, the same again": 8,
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

  // 19 §D9 (1 January 2027). Each of these answers the same whatever the email
  // has; the round trips differ, and a smallest answer time hides that.
  it("every public sign-in route, with each kind of email, stays within its budget", async () => {
    const trips: Record<string, number> = {};
    const send = async (name: string, path: string, request: PromiseLike<Response>) => {
      expect((await request).status, name).toBeLessThan(500);
      trips[name] = queriesFor("POST", `/api/v1/auth/${path}`);
    };
    const post = (path: string, body: object, agent = newAgent()) => agent.post(`/api/v1/auth/${path}`).send(body);
    const strangers = { password: "Str4nger!Passw0rd", confirmPassword: "Str4nger!Passw0rd" };
    const email = uniqueEmail("trips");
    const taken = (await signUpVerified()).email;

    await send("sign-up, a new email", "sign-up", signUp(newAgent(), { email }));
    await send("sign-up, an unfinished one", "sign-up", signUp(newAgent(), { email }));
    await send("sign-up, an account", "sign-up", signUp(newAgent(), { email: taken, ...strangers }));
    await send("login, an unfinished one", "login", login(newAgent(), email));
    await send("login, the password of a sign-up again", "login", login(newAgent(), taken, strangers.password));
    await send("login, a wrong password", "login", login(newAgent(), taken, "N0t!ThePassw0rd"));
    await send("resend-otp, an unfinished one", "resend-otp", post("resend-otp", { email }));
    await send("resend-otp, an account", "resend-otp", post("resend-otp", { email: taken }));
    await send("request-password-reset", "request-password-reset", post("request-password-reset", { email: taken }));
    const reset = { newPassword: PASSWORD, confirmPassword: PASSWORD };
    await send("reset-password, a wrong code", "reset-password", post("reset-password", { email: taken, otp: "000000", ...reset }));
    const otp = (await latestEmail(email))!.code;
    await send("verify-email, a wrong code", "verify-email", post("verify-email", { email: taken, otp: "000000" }));
    await send("verify-email, the code alone", "verify-email", post("verify-email", { email, otp }));
    await send("verify-email, with the password", "verify-email", post("verify-email", { email, otp, password: PASSWORD }));
    await send("verify-email, the same again", "verify-email", post("verify-email", { email, otp, password: PASSWORD }));

    const over = Object.entries(trips).filter(([name, count]) => count > (PUBLIC_BUDGET[name] ?? 0));
    expect(Object.fromEntries(over)).toEqual({});
  });
});
