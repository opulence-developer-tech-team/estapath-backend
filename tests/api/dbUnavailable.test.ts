import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, describe, expect, it, vi } from "vitest";
import config from "../../src/config";
import { dbConnectOptions } from "../../src/config/db";
import { MessageResponse } from "../../src/utils/enum";
import { SERVICE_UNAVAILABLE, isDatabaseUnavailable } from "../../src/utils/error";
import { userService } from "../../src/user/service";
import { PASSWORD, login, newAgent, signUpVerified } from "../helpers/api";

// P2-FIX: when the database can't be reached, the API answers 503 within a
// few seconds (serverSelectionTimeoutMS 5000) instead of hanging.

const FAST_MS = 6_500;

const expectUnavailable = (res: { status: number; body: { message: string; description: string }; headers: Record<string, string> }) => {
  expect(res.status).toBe(503);
  expect(res.body.message).toBe(MessageResponse.Unavailable);
  expect(res.body.description).toBe(SERVICE_UNAVAILABLE);
  expect(res.headers["retry-after"]).toBe("5");
};

const timed = async <T>(fn: () => Promise<T>) => {
  const started = Date.now();
  const result = await fn();
  return { result, ms: Date.now() - started };
};

describe("database unavailable", () => {
  afterAll(async () => {
    vi.restoreAllMocks();
    // Back to this file's own database, so the shared teardown can drop it.
    await mongoose.disconnect();
    await mongoose.connect(config.db.uri);
  });

  it("answers a query that can't reach the database with a 503", async () => {
    const unreachable = Object.assign(new Error("Server selection timed out after 5000 ms"), { name: "MongoServerSelectionError" });
    vi.spyOn(userService, "findForLogin").mockRejectedValueOnce(unreachable);

    const res = await login(newAgent(), "someone@example.com", PASSWORD);
    expectUnavailable(res);
  });

  it("recognises unreachable-database errors, and only those", () => {
    expect(isDatabaseUnavailable({ name: "MongoNetworkTimeoutError" })).toBe(true);
    expect(isDatabaseUnavailable({ name: "MongooseError", message: "Operation `users.findOne()` buffering timed out after 5000ms" })).toBe(true);
    expect(isDatabaseUnavailable({ name: "Error", cause: { name: "MongoServerSelectionError" } })).toBe(true);
    expect(isDatabaseUnavailable({ name: "MongoServerError", code: 11000 })).toBe(false);
    expect(isDatabaseUnavailable(new Error("boom"))).toBe(false);
  });

  it("answers 503 within a few seconds when the database server goes away", async () => {
    const owner = await signUpVerified();

    // A database of its own that can be stopped without touching other files.
    const server = await MongoMemoryServer.create();
    await mongoose.disconnect();
    await mongoose.connect(server.getUri(), dbConnectOptions());
    await server.stop();

    const signIn = await timed(() => login(newAgent(), owner.email, PASSWORD));
    expectUnavailable(signIn.result);
    expect(signIn.ms).toBeLessThan(FAST_MS);

    // A signed-in page's read, and a write.
    const estates = await timed(() => owner.agent.get("/api/v1/estates"));
    expectUnavailable(estates.result);
    expect(estates.ms).toBeLessThan(FAST_MS);

    const signUp = await timed(() =>
      newAgent().post("/api/v1/auth/sign-up").send({
        organizationName: "Down Homes",
        country: "NG",
        currency: "NGN",
        timezone: "Africa/Lagos",
        firstName: "Ada",
        lastName: "Obi",
        email: "down@example.com",
        password: PASSWORD,
        confirmPassword: PASSWORD,
      })
    );
    expectUnavailable(signUp.result);
    expect(signUp.ms).toBeLessThan(FAST_MS);
  });
});
