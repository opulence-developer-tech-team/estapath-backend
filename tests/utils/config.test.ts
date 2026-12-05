import { afterEach, describe, expect, it, vi } from "vitest";

// P1-SEC: what production startup refuses, and what it turns off. Config is
// loaded as production would, without reading any .env.

const loadProduction = async (overrides: Record<string, string> = {}) => {
  vi.resetModules();
  vi.doMock("dotenv", () => ({ default: { config: () => ({}) } }));
  const env: Record<string, string> = {
    NODE_ENV: "production",
    APP_URL: "https://app.estapath.example",
    API_URL: "https://api.estapath.example",
    MAIL_TRANSPORT: "zeptomail",
    ENABLE_TEST_OUTBOX: "false",
    SEED_PASSWORD: "",
    WALKTHROUGH_RESET_MONGODB_URI: "",
    ...overrides,
  };
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  return (await import("../../src/config")).default;
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock("dotenv");
  vi.resetModules();
});

describe("production startup", () => {
  it("starts with production settings: autoIndex off, Secure cookies, HSTS", async () => {
    const config = await loadProduction();
    expect(config.db.autoIndex).toBe(false);
    expect(config.cookies.secure).toBe(true);
    expect(config.app.hsts).toBe(true);
  });

  it.each([
    ["a seed password", { SEED_PASSWORD: "Demo!Passw0rd" }, "SEED_PASSWORD must never be set in production."],
    ["the walkthrough reset's database user", { WALKTHROUGH_RESET_MONGODB_URI: "mongodb://reset@db.example/estapath-test" }, "WALKTHROUGH_RESET_MONGODB_URI must never be set in production."],
    ["the test outbox", { ENABLE_TEST_OUTBOX: "true" }, "ENABLE_TEST_OUTBOX must never be set in production."],
    ["in-memory email", { MAIL_TRANSPORT: "memory" }, "MAIL_TRANSPORT=memory is for tests only."],
    ["logged email on a real domain", { MAIL_TRANSPORT: "log" }, "MAIL_TRANSPORT=log is refused in production except on http://localhost."],
  ])("refuses %s", async (_, overrides, message) => {
    await expect(loadProduction(overrides)).rejects.toThrow(message);
  });

  it("allows logged email for a production-mode run on localhost, without HSTS", async () => {
    const config = await loadProduction({ MAIL_TRANSPORT: "log", APP_URL: "http://localhost:3000", API_URL: "http://localhost:4000" });
    expect(config.mail.transport).toBe("log");
    expect(config.app.hsts).toBe(false);
  });
});
