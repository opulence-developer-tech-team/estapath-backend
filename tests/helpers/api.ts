import crypto from "crypto";
import request, { Response } from "supertest";
import TestAgent from "supertest/lib/agent";
import app from "../../src/app";
import { CookieName } from "../../src/utils/enum";
import { Permission, Role } from "../../src/user/enum";
import { ISignedUpAccount, ISignUpOverrides } from "./interface";
import { platformAdminService } from "../../src/platformAdmin/service";
import { PlatformAdminRole } from "../../src/platformAdmin/enum";

export const PASSWORD = "Str0ng!Passw0rd";

// Every write the web app sends carries an Idempotency-Key (A1, 14 December
// 2026); so does every write a test agent sends, a fresh one each time. A
// test that sets its own key afterwards (.set) replaces it.
const WRITES = new Set(["post", "put", "patch", "delete"]);
export const withKeys = (agent: TestAgent): TestAgent =>
  new Proxy(agent, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (typeof property === "string" && WRITES.has(property)) {
        return (...args: unknown[]) => (value as (...a: unknown[]) => request.Test).apply(target, args).set("Idempotency-Key", crypto.randomUUID());
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

// A supertest agent keeps cookies between requests, like a browser.
export const newAgent = () => withKeys(request.agent(app));

export const uniqueEmail = (prefix = "user") => `${prefix}.${crypto.randomBytes(5).toString("hex")}@example.com`;

// The latest code or link emailed to an address, through the test-support
// route the end-to-end tests also use.
export const latestEmail = async (email: string) => {
  const res = await request(app).get("/api/v1/test-support/outbox").query({ email });
  return res.body.data as { subject: string; code: string | null; link: string | null } | null;
};

// The value a response set for one cookie ("" when it was cleared).
export const cookieFrom = (res: Response, name: CookieName): string | undefined => {
  const header = res.headers["set-cookie"] as unknown as string[] | undefined;
  const cookie = header?.find((c) => c.startsWith(`${name}=`));
  return cookie?.split(";")[0].slice(name.length + 1);
};

export const signUp = (agent: TestAgent, overrides: ISignUpOverrides = {}) => {
  const email = overrides.email ?? uniqueEmail("owner");
  return agent.post("/api/v1/auth/sign-up").send({
    organizationName: "Sunrise Estates",
    country: "NG",
    currency: "NGN",
    timezone: "Africa/Lagos",
    firstName: "Ada",
    lastName: "Obi",
    email,
    password: PASSWORD,
    confirmPassword: PASSWORD,
    ...overrides,
  });
};

// Sign up and verify: the agent is signed in as a new organisation's owner.
export const signUpVerified = async (overrides: ISignUpOverrides = {}): Promise<ISignedUpAccount> => {
  const agent = newAgent();
  const email = overrides.email ?? uniqueEmail("owner");
  const signUpRes = await signUp(agent, { ...overrides, email });
  if (signUpRes.status !== 201) throw new Error(`sign-up failed: ${JSON.stringify(signUpRes.body)}`);

  const { code } = (await latestEmail(email))!;
  const verified = await agent.post("/api/v1/auth/verify-email").send({ email, otp: code });
  if (verified.status !== 200) throw new Error(`verify failed: ${JSON.stringify(verified.body)}`);

  return { agent, email, password: PASSWORD, user: verified.body.data.user, organization: verified.body.data.organization };
};

export const login = (agent: TestAgent, email: string, password = PASSWORD) =>
  agent.post("/api/v1/auth/login").send({ email, password });

// The token from the latest invitation emailed to an address.
export const invitationTokenFor = async (email: string) => {
  const link = (await latestEmail(email))?.link;
  if (!link) throw new Error(`no invitation emailed to ${email}`);
  return new URL(link).searchParams.get("token")!;
};

export const acceptInvitation = (agent: TestAgent, token: string, firstName = "Tunde") =>
  agent.post("/api/v1/invitations/accept").send({ token, firstName, lastName: "Bello", password: PASSWORD, confirmPassword: PASSWORD });

// An owner invites a sales rep, who accepts; returns the rep's signed-in agent.
export const inviteSalesRep = async (owner: TestAgent, permissions: Permission[] = []) => {
  const email = uniqueEmail("rep");
  const invited = await owner.post("/api/v1/invitations").send({ email, role: Role.SalesRep, permissions });
  if (invited.status !== 201) throw new Error(`invite failed: ${JSON.stringify(invited.body)}`);
  const agent = newAgent();
  const accepted = await acceptInvitation(agent, await invitationTokenFor(email));
  if (accepted.status !== 201) throw new Error(`accept failed: ${JSON.stringify(accepted.body)}`);
  return { agent, email, user: accepted.body.data.user as { id: string; firstName: string; lastName: string } };
};

// A platform admin, signed in on their own agent.
export const signedInPlatformAdmin = async (role = PlatformAdminRole.SuperAdmin) => {
  const email = uniqueEmail("staff");
  const admin = await platformAdminService.createPlatformAdmin({ email, firstName: "Sam", lastName: "Support", password: PASSWORD, role });
  const agent = newAgent();
  const res = await agent.post("/api/v1/platform-admin/auth/login").send({ email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`platform login failed: ${JSON.stringify(res.body)}`);
  return { agent, email, id: String(admin._id) };
};
