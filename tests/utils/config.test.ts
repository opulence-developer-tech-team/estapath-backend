import { afterEach, describe, expect, it, vi } from "vitest";
import { PRODUCTION_FILES } from "../helpers/productionEnv";

// P1-SEC: what production startup refuses, and what it turns off. Config is
// loaded as production would, without reading any .env.

const loadProduction = async (overrides: Record<string, string | undefined> = {}) => {
  vi.resetModules();
  vi.doMock("dotenv", () => ({ default: { config: () => ({}) } }));
  const env: Record<string, string | undefined> = {
    NODE_ENV: "production",
    APP_URL: "https://app.estapath.example",
    API_URL: "https://api.estapath.example",
    MAIL_TRANSPORT: "zeptomail",
    ENABLE_TEST_OUTBOX: "false",
    SEED_PASSWORD: "",
    // Not set at all: production refuses even an empty one.
    WALKTHROUGH_RESET_MONGODB_URI: undefined,
    // A real domain needs the real AI provider (test-only placeholder).
    ANTHROPIC_API_KEY: "test-only-anthropic-key",
    AI_PROVIDER: undefined,
    ...PRODUCTION_FILES,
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
    expect(config.ai.provider).toBe("anthropic");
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
    // Phase 5a: made-up AI answers never reach a real customer.
    ["the fake AI provider on a real domain", { ANTHROPIC_API_KEY: undefined }, "The fake AI provider is refused in production except on http://localhost."],
    ["the fake AI provider asked for by name", { AI_PROVIDER: "fake" }, "The fake AI provider is refused in production except on http://localhost."],
    ["the Anthropic provider without a key", { AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "" }, "AI_PROVIDER=anthropic needs ANTHROPIC_API_KEY."],
    ["files on the server's own disk", { STORAGE_DRIVER: "local" }, "STORAGE_DRIVER=local is refused in production"],
    ["no storage named at all", { STORAGE_DRIVER: undefined }, "STORAGE_DRIVER=local is refused in production"],
    ["cloud files without their settings", { STORAGE_S3_BUCKET: "", STORAGE_S3_SECRET_ACCESS_KEY: undefined }, "STORAGE_DRIVER=s3 needs STORAGE_S3_BUCKET, STORAGE_S3_SECRET_ACCESS_KEY."],
    // 18 §E2, correction 5: apart from the files, and never on the server.
    ["the list of removals on the server's own disk", { REMOVAL_LIST_DRIVER: undefined }, "REMOVAL_LIST_DRIVER=local is refused in production"],
    ["the list of removals without its settings", { REMOVAL_LIST_S3_BUCKET: "" }, "REMOVAL_LIST_DRIVER=s3 needs REMOVAL_LIST_S3_BUCKET."],
    ["the list of removals kept with the files", { REMOVAL_LIST_S3_ENDPOINT: "https://FILES.example/", REMOVAL_LIST_S3_BUCKET: "files" }, "The list of removals must not be kept with the files"],
    ["an unknown AI provider", { AI_PROVIDER: "openai" }, "AI_PROVIDER must be one of: anthropic, fake."],
    ["a negative platform cap", { AI_PLATFORM_MONTHLY_CAP_USD: "-5" }, "AI_PLATFORM_MONTHLY_CAP_USD must be a number of US dollars, 0 or more."],
  ])("refuses %s", async (_, overrides, message) => {
    await expect(loadProduction(overrides)).rejects.toThrow(message);
  });

  // Part 8.2, correction 6. APP_URL falls back to localhost when nobody sets
  // it, so a real server that forgot it counted as this Mac: it started with
  // the fake AI and wrote sign-in codes to its log.
  const LOCAL = { MAIL_TRANSPORT: "log", AI_PROVIDER: "fake", ANTHROPIC_API_KEY: undefined };
  it.each([
    ["without APP_URL", { APP_URL: undefined }, "APP_URL must be set in production."],
    ["with an empty APP_URL", { APP_URL: "" }, "APP_URL must be set in production."],
    ["without API_URL", { API_URL: undefined }, "API_URL must be set in production."],
    ["without APP_URL, asking for what only this Mac may have", { ...LOCAL, APP_URL: undefined }, "APP_URL must be set in production."],
    ["with only the app on localhost: logged emails", { MAIL_TRANSPORT: "log", APP_URL: "http://localhost:3000" }, "MAIL_TRANSPORT=log is refused in production except on http://localhost."],
    ["with only the API on localhost: the fake AI", { AI_PROVIDER: "fake", API_URL: "http://localhost:4000" }, "The fake AI provider is refused in production except on http://localhost."],
    ["with the app on localhost and the API not: the fake AI", { AI_PROVIDER: "fake", APP_URL: "http://localhost:3000" }, "The fake AI provider is refused in production except on http://localhost."],
    ["with the test Google service on a real domain", { GOOGLE_TEST_SERVICE_URL: "http://localhost:4300" }, "GOOGLE_TEST_SERVICE_URL is refused in production except on http://localhost."],
    ["with the test Google service and only the app on localhost", { GOOGLE_TEST_SERVICE_URL: "http://localhost:4300", APP_URL: "http://localhost:3000" }, "GOOGLE_TEST_SERVICE_URL is refused in production except on http://localhost."],
    ["with half of Google's settings", { GOOGLE_CLIENT_ID: "id" }, "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET go together"],
    ["with the other half", { GOOGLE_CLIENT_SECRET: "s3cret" }, "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET go together"],
    ["with a name that only begins like localhost", { ...LOCAL, APP_URL: "http://localhost.evil.example", API_URL: "http://localhost:4000" }, "is refused in production except on http://localhost."],
  ])("refuses to start %s", async (_, overrides, message) => {
    await expect(loadProduction(overrides)).rejects.toThrow(message);
  });

  // 18 §E1, correction 1: until a lawyer has answered, the number isn't set.
  it("how long a paid buyer's locked record is kept: not set in production, and read by country when it is", async () => {
    expect((await loadProduction({ IDENTITY_RECORD_YEARS: undefined })).buyerRemoval.identityRecordYears).toEqual({});
    const { marketConfig } = await import("../../src/config/market");
    expect(marketConfig.identityRecordYears("NG")).toBeUndefined();
    vi.resetModules();
    expect((await loadProduction({ IDENTITY_RECORD_YEARS: "NG=0, GH=7" })).buyerRemoval.identityRecordYears).toEqual({ NG: 0, GH: 7 });
    vi.resetModules();
    await expect(loadProduction({ IDENTITY_RECORD_YEARS: "five" })).rejects.toThrow("IDENTITY_RECORD_YEARS must look like NG=5");
  });

  // The reset's login must not exist on a production server at all: even
  // present but empty, or blank, it means a test .env reached production.
  it.each([
    ["empty", ""],
    ["blank", "   "],
  ])("refuses the walkthrough reset's login when it is set but %s", async (_, value) => {
    await expect(loadProduction({ WALKTHROUGH_RESET_MONGODB_URI: value })).rejects.toThrow("WALKTHROUGH_RESET_MONGODB_URI must never be set in production.");
  });

  it("never shows the reset login's value in the refusal", async () => {
    const value = "mongodb+srv://reset-user:Sup3rSecretPw@cluster.example/estapath-test";
    const error = await loadProduction({ WALKTHROUGH_RESET_MONGODB_URI: value }).catch((caught: Error) => caught);
    expect(error).toBeInstanceOf(Error);
    for (const part of ["Sup3rSecretPw", "reset-user", "cluster.example", "mongodb+srv://"]) expect((error as Error).message).not.toContain(part);
    expect((error as Error).message).toBe("WALKTHROUGH_RESET_MONGODB_URI must never be set in production. Remove it from this server's environment; production uses only MONGODB_URI and MIGRATION_MONGODB_URI (RUNBOOK.md §8).");
  });

  it("allows logged email for a production-mode run on localhost, without HSTS", async () => {
    const config = await loadProduction({ MAIL_TRANSPORT: "log", APP_URL: "http://localhost:3000", API_URL: "http://localhost:4000" });
    expect(config.mail.transport).toBe("log");
    expect(config.app.hsts).toBe(false);
  });

  it("the test Google service: a production-mode run on localhost only, and never shown in a refusal", async () => {
    const config = await loadProduction({ ...LOCAL, GOOGLE_TEST_SERVICE_URL: "http://localhost:4300/", GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s3cret", APP_URL: "http://localhost:3000", API_URL: "http://localhost:4000" });
    expect(config.google).toMatchObject({ testServiceUrl: "http://localhost:4300", clientId: "id" });
    vi.resetModules();
    const error = await loadProduction({ GOOGLE_CLIENT_SECRET: "s3cret" }).catch((caught: Error) => caught);
    expect((error as Error).message).not.toContain("s3cret");
  });

  it("allows the fake AI provider for a production-mode run on localhost (the walkthrough)", async () => {
    const config = await loadProduction({ AI_PROVIDER: "fake", ANTHROPIC_API_KEY: undefined, APP_URL: "http://localhost:3000", API_URL: "http://localhost:4000" });
    expect(config.ai.provider).toBe("fake");
  });
});
