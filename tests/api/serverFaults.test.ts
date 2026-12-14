import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import app from "../../src/app";
import { CallerAgent } from "../../src/testSupport/enum";
import { signUpVerified } from "../helpers/api";

// Doc 10 §8.11: a test-only switch that makes the web server's next calls to
// a path fail, slow down or drop, so the end-to-end tests can drive the
// fallback to the browser. Mounted only with the test outbox, which
// production refuses (tests/utils/config.test.ts); it never touches a call
// from a browser.

const ORIGIN = "http://localhost:3000";
const setFaults = (faults: unknown[]) => request(app).put("/api/v1/test-support/server-faults").set("Origin", ORIGIN).send({ faults });

afterEach(async () => {
  await request(app).delete("/api/v1/test-support/server-faults").set("Origin", ORIGIN);
});

describe("test-support server faults", () => {
  it("fails the web server's next call to a path with the status asked for, once", async () => {
    const owner = await signUpVerified();
    expect((await setFaults([{ path: "/dashboard", status: 503, times: 1 }])).status).toBe(200);

    const first = await owner.agent.get("/api/v1/dashboard").set("User-Agent", CallerAgent.WebServer);
    expect(first.status).toBe(503);
    const second = await owner.agent.get("/api/v1/dashboard").set("User-Agent", CallerAgent.WebServer);
    expect(second.status).toBe(200);
  });

  it("never applies to a browser's call", async () => {
    const owner = await signUpVerified();
    await setFaults([{ path: "/dashboard", status: 500, times: 5 }]);
    const res = await owner.agent.get("/api/v1/dashboard").set("User-Agent", "Mozilla/5.0");
    expect(res.status).toBe(200);
  });

  it("matches a path ending in * as a prefix, and only GETs", async () => {
    const owner = await signUpVerified();
    await setFaults([{ path: "/buyers*", status: 404, times: 3 }]);
    expect((await owner.agent.get("/api/v1/buyers?limit=5").set("User-Agent", CallerAgent.WebServer)).status).toBe(404);
    expect((await owner.agent.get("/api/v1/buyers/0123456789abcdef01234567").set("User-Agent", CallerAgent.WebServer)).status).toBe(404);
    expect((await owner.agent.get("/api/v1/dashboard").set("User-Agent", CallerAgent.WebServer)).status).toBe(200);
  });

  it("delays the call, then answers it normally", async () => {
    const owner = await signUpVerified();
    await setFaults([{ path: "/dashboard", delayMs: 400, times: 1 }]);
    const started = Date.now();
    const res = await owner.agent.get("/api/v1/dashboard").set("User-Agent", CallerAgent.WebServer);
    expect(res.status).toBe(200);
    expect(Date.now() - started).toBeGreaterThanOrEqual(400);
  });

  it("drops the connection without an answer", async () => {
    const owner = await signUpVerified();
    await setFaults([{ path: "/dashboard", drop: true, times: 1 }]);
    await expect(owner.agent.get("/api/v1/dashboard").set("User-Agent", CallerAgent.WebServer)).rejects.toThrow();
  });

  it("refuses unknown keys and a fault with nothing to do", async () => {
    expect((await setFaults([{ path: "/dashboard", times: 1 }])).status).toBe(400);
    expect((await setFaults([{ path: "/dashboard", status: 503, times: 1, extra: true }])).status).toBe(400);
    expect((await setFaults([{ path: "dashboard", status: 503, times: 1 }])).status).toBe(400);
  });

  it("is a write from the app's origin only", async () => {
    const res = await request(app).put("/api/v1/test-support/server-faults").set("Origin", "https://evil.example").send({ faults: [] });
    expect(res.status).toBe(403);
  });
});
