import { Response } from "supertest";
import TestAgent from "supertest/lib/agent";
import { expect } from "vitest";
import config from "../../src/config";
import { googleClient } from "../../src/googleSignIn/client";
import { IGooglePending } from "../../src/googleSignIn/interface";
import { GoogleTestService, ITestPerson, TEST_CLIENT } from "./googleTestService";

// Signing in "with Google" in an API test, through the test Google service.

export const withTestGoogle = async () => {
  const service = await new GoogleTestService().start();
  config.google.clientId = TEST_CLIENT.id;
  config.google.clientSecret = TEST_CLIENT.secret;
  config.google.testServiceUrl = service.url;
  googleClient.forget();
  return service;
};

export const withoutGoogle = async (service: GoogleTestService) => {
  Object.assign(config.google, { clientId: "", clientSecret: "", testServiceUrl: "", timeoutMs: 10_000 });
  googleClient.forget();
  await service.stop();
};

export const startGoogle = async (agent: TestAgent, redirectTo?: string): Promise<string> => {
  const res = await agent.post("/api/v1/auth/google/start").send(redirectTo === undefined ? {} : { redirectTo });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.data.url as string;
};

// The browser follows Google's address back to the API.
export const comeBack = (agent: TestAgent, back: string): Promise<Response> => {
  const { pathname, search } = new URL(back);
  return agent.get(`${pathname}${search}`).redirects(0) as unknown as Promise<Response>;
};

export const pendingPage = async (agent: TestAgent): Promise<IGooglePending> => {
  const res = await agent.get("/api/v1/auth/google/pending");
  expect(res.status).toBe(200);
  expect(res.headers["cache-control"]).toBe("no-store");
  return res.body.data as IGooglePending;
};

// There and back, as one person; the answer to the return.
export const throughGoogle = async (agent: TestAgent, service: GoogleTestService, person: ITestPerson, redirectTo?: string) => comeBack(agent, service.approve(await startGoogle(agent, redirectTo), person));
