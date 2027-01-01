import { Response } from "supertest";
import TestAgent from "supertest/lib/agent";
import { describe, expect, it } from "vitest";
import { User } from "../../src/user/entity";
import { Role, UserStatus } from "../../src/user/enum";
import { UnscopedReason } from "../../src/utils/enum";
import { inviteSalesRep, latestEmail, login, newAgent, PASSWORD, signUp, signUpVerified, uniqueEmail } from "../helpers/api";
import { asOrganization } from "../helpers/context";

// 19 §D9, correction 1: somebody who hasn't proved that an email is theirs
// gets the same status, words, data and headers, whatever the email has.

const edit = async (email: string, update: object) => {
  const user = (await User.findOne({ email }).setOptions({ unscoped: UnscopedReason.EmailUniquenessCheck }).lean())!;
  await asOrganization(user.organizationId, () => User.updateOne({ _id: user._id }, update));
};

// Every kind of account an email can have, each just made.
const KINDS: Record<string, () => Promise<string>> = {
  none: async () => uniqueEmail("nobody"),
  "an unfinished sign-up": async () => {
    const email = uniqueEmail("unfinished");
    await signUp(newAgent(), { email, password: "Th3irs!Passw0rd", confirmPassword: "Th3irs!Passw0rd" });
    return email;
  },
  "a verified Owner": async () => (await signUpVerified()).email,
  "a sales rep": async () => (await inviteSalesRep((await signUpVerified()).agent)).email,
  "an invitation": async () => {
    const email = uniqueEmail("invited");
    const { agent } = await signUpVerified();
    expect((await agent.post("/api/v1/invitations").send({ email, role: Role.SalesRep, permissions: [] })).status).toBe(201);
    return email;
  },
  "a deactivated person": async () => {
    const { email } = await inviteSalesRep((await signUpVerified()).agent);
    await edit(email, { $set: { status: UserStatus.Deactivated, deactivatedAt: new Date() } });
    return email;
  },
  "Google and no password": async () => {
    const { email } = await signUpVerified();
    await edit(email, { $set: { googleSub: `sub-${email}`, googleEmail: email, googleJoinedAt: new Date() }, $unset: { passwordHash: 1 } });
    return email;
  },
};

const WRONG_CODE = "000000";
const verify = (agent: TestAgent, email: string) => agent.post("/api/v1/auth/verify-email").send({ email, otp: WRONG_CODE });
const resend = (agent: TestAgent, email: string) => agent.post("/api/v1/auth/resend-otp").send({ email });
const askReset = (agent: TestAgent, email: string) => agent.post("/api/v1/auth/request-password-reset").send({ email });
const reset = (agent: TestAgent, email: string) => agent.post("/api/v1/auth/reset-password").send({ email, otp: WRONG_CODE, newPassword: PASSWORD, confirmPassword: PASSWORD });
const wrongPassword = (agent: TestAgent, email: string) => login(agent, email, "N0t!ThePassw0rd");

// Nobody's account has this password: a person's own, typed at sign-in, does
// open their account, and may.
const STRANGERS = "Str4nger!Passw0rd";
const strangerSignsUp = (agent: TestAgent, email: string) => signUp(agent, { email, password: STRANGERS, confirmPassword: STRANGERS });

// What a stranger might send, in order, from one browser.
const TRIES: Record<string, (agent: TestAgent, email: string) => Promise<Response[]>> = {
  "signing up": async (agent, email) => [await strangerSignsUp(agent, email)],
  "signing up twice": async (agent, email) => [await strangerSignsUp(agent, email), await strangerSignsUp(agent, email)],
  "signing up, then in with that password": async (agent, email) => [await strangerSignsUp(agent, email), await login(agent, email, STRANGERS), await login(newAgent(), email, STRANGERS)],
  "signing up, then a wrong code, then a new code": async (agent, email) => [await strangerSignsUp(agent, email), await verify(agent, email), await resend(agent, email)],
  "a wrong code": async (agent, email) => [await verify(agent, email)],
  "six wrong codes": async (agent, email) => {
    const answers = [];
    for (let i = 0; i < 6; i += 1) answers.push(await verify(agent, email));
    return answers;
  },
  "asking for a new code, twice": async (agent, email) => [await resend(agent, email), await resend(agent, email)],
  "asking to reset, then a wrong code, six times": async (agent, email) => {
    const answers = [await askReset(agent, email)];
    for (let i = 0; i < 6; i += 1) answers.push(await reset(agent, email));
    return answers;
  },
  "a reset code nobody asked for": async (agent, email) => [await reset(agent, email)],
  "a wrong password": async (agent, email) => [await wrongPassword(agent, email)],
  "signing up, then wrong and right passwords until it locks": async (agent, email) => {
    const answers = [await strangerSignsUp(agent, email)];
    for (let i = 0; i < 6; i += 1) answers.push(await wrongPassword(agent, email));
    answers.push(await login(agent, email, STRANGERS));
    for (let i = 0; i < 5; i += 1) answers.push(await wrongPassword(agent, email));
    return answers;
  },
};

const IGNORED = new Set(["date", "etag", "content-length", "x-request-id", "ratelimit", "ratelimit-remaining", "ratelimit-reset", "retry-after"]);

// Everything a browser can see, with what differs from one request to the
// next by itself taken out.
const seen = (res: Response, email: string) => ({
  status: res.status,
  body: JSON.parse(JSON.stringify(res.body).replaceAll(email, "EMAIL").replace(/"retryAfterSeconds":\d+/, '"retryAfterSeconds":0')),
  headers: Object.entries(res.headers as Record<string, string | string[]>)
    .filter(([name]) => !IGNORED.has(name))
    .map(([name, value]) => (name === "set-cookie" ? [name, (value as string[]).map((cookie) => cookie.replace(/=[^;]*/, "=…").replace(/Expires=[^;]*/, "Expires=…"))] : [name, value])),
});

describe("who learns that an email has an account", () => {
  for (const [name, tries] of Object.entries(TRIES)) {
    it(`nobody, by ${name}`, async () => {
      const answers: Record<string, unknown> = {};
      for (const [kind, make] of Object.entries(KINDS)) {
        const email = await make();
        answers[kind] = (await tries(newAgent(), email)).map((res) => seen(res, email));
      }
      const { none, ...others } = answers;
      for (const [kind, answer] of Object.entries(others)) expect.soft(answer, kind).toEqual(none);
    });
  }
});

// The last email's subject and words are read by the owner of the inbox only.
describe("who is told the truth", () => {
  it("the owner of a verified email, by email, and their account is as it was", async () => {
    const { email, agent } = await signUpVerified();
    await signUp(newAgent(), { email, organizationName: "Another Company", password: "An0ther!Passw0rd", confirmPassword: "An0ther!Passw0rd" });
    expect((await latestEmail(email))!.subject).toBe("You already have an Estapath account");
    expect((await agent.get("/api/v1/auth/me")).status).toBe(200);
    expect((await login(newAgent(), email)).body.data.user.email).toBe(email);
  });
});
