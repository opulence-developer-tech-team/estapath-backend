import crypto from "crypto";
import http from "http";
import { AddressInfo } from "net";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import config from "../../src/config";
import { CookieName, MessageResponse, UnscopedReason } from "../../src/utils/enum";
import { DEADLINE_PASSED } from "../../src/utils/error";
import { requestContext } from "../../src/utils/requestContext";
import { zonedTime } from "../../src/utils/zonedTime";
import { buyerService } from "../../src/buyer/service";
import { Buyer } from "../../src/buyer/entity";
import { User } from "../../src/user/entity";
import { Role } from "../../src/user/enum";
import { PaymentState } from "../../src/paymentState/entity";
import { importJobs } from "../../src/importBatch/jobs";
import { importBatchService } from "../../src/importBatch/service";
import app from "../../src/app";
import request from "supertest";
import { AiRun } from "../../src/aiRun/entity";
import { AiSuggestion } from "../../src/aiSuggestion/entity";
import { activeEstate, suggest } from "../helpers/ai";
import { PASSWORD, cookieFrom, invitationTokenFor, latestEmail, newAgent, signUp, signUpVerified, uniqueEmail } from "../helpers/api";

// A1 (14 December 2026): a write the server finished after the browser gave
// up. Sending it again (Try again, a second tap, a reload) must give the
// person the right answer, never a wrong error or a second record.

const key = () => crypto.randomUUID();
const KEY = "Idempotency-Key";
const today = () => zonedTime.calendarDate(new Date(), "Africa/Lagos");

let owner: TestAgent;
let orgId: string;
let phone = 7_300_000;
const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await fn());
const buyerBody = () => ({ name: `Repeat Buyer ${++phone}`, phone: `0803${phone}`, source: "referral" });

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
});

afterEach(() => vi.restoreAllMocks());

describe("signed-in creates with an Idempotency-Key", () => {
  it("adding a buyer twice with the same key gives the same buyer, not 'phone already exists'", async () => {
    const body = buyerBody();
    const k = key();
    const first = await owner.post("/api/v1/buyers").set(KEY, k).send(body);
    expect(first.status, first.body.description).toBe(201);
    const again = await owner.post("/api/v1/buyers").set(KEY, k).send(body);
    expect(again.status, again.body.description).toBe(201);
    expect(again.headers["idempotent-replayed"]).toBe("true");
    expect(again.body.data.buyer.id).toBe(first.body.data.buyer.id);
    expect(await inOrg(() => Buyer.countDocuments({ phoneE164: first.body.data.buyer.phoneE164 }))).toBe(1);
  });

  it("a note sent twice with the same key is saved once", async () => {
    const buyer = (await owner.post("/api/v1/buyers").send(buyerBody())).body.data.buyer;
    const k = key();
    const body = { body: "Called, will visit on Saturday" };
    expect((await owner.post(`/api/v1/buyers/${buyer.id}/notes`).set(KEY, k).send(body)).status).toBe(201);
    expect((await owner.post(`/api/v1/buyers/${buyer.id}/notes`).set(KEY, k).send(body)).status).toBe(201);
    const timeline = (await owner.get(`/api/v1/buyers/${buyer.id}/timeline`)).body.data.events as { type: string; body?: string; details?: { body?: string } }[];
    const notes = timeline.filter((event) => JSON.stringify(event).includes("will visit on Saturday"));
    expect(notes).toHaveLength(1);
  });

  it("the same key with a different body is refused (422), so nothing is mixed up", async () => {
    const k = key();
    expect((await owner.post("/api/v1/buyers").set(KEY, k).send(buyerBody())).status).toBe(201);
    expect((await owner.post("/api/v1/buyers").set(KEY, k).send(buyerBody())).status).toBe(422);
  });

  it("a create without a key is refused (400): the web app always sends one", async () => {
    const res = await owner.post("/api/v1/buyers").unset(KEY).send(buyerBody());
    expect(res.status).toBe(400);
    expect(res.body.description).toMatch(/Idempotency-Key/);
  });
});

// Time stands still in these two tests, and moves only when the test moves
// it: how busy the machine is decides nothing (29 December 2026; they raced
// a real clock with 100 and 150 ms deadlines before). The deadline is the
// real one.
describe("the server's deadline", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());
  const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);
  const createTaking = (ms: number) => {
    const create = buyerService.create.bind(buyerService);
    vi.spyOn(buyerService, "create").mockImplementation(async (doc, session) => {
      const created = await create(doc, session);
      pass(ms);
      return created;
    });
  };

  it("a write still running at the deadline is rolled back and answered 503; nothing is saved", async () => {
    createTaking(config.http.writeDeadlineMs + 1);
    const body = buyerBody();
    const res = await owner.post("/api/v1/buyers").set(KEY, key()).send(body);
    expect(res.status).toBe(503);
    expect(res.body.description).toBe(DEADLINE_PASSED);
    expect(await inOrg(() => Buyer.countDocuments({ name: body.name }))).toBe(0);
  });

  it("a write that ends just inside the deadline is saved", async () => {
    createTaking(config.http.writeDeadlineMs);
    const body = buyerBody();
    const res = await owner.post("/api/v1/buyers").set(KEY, key()).send(body);
    expect(res.status, res.body.description).toBe(201);
    expect(await inOrg(() => Buyer.countDocuments({ name: body.name }))).toBe(1);
  });

  it("the time spent sending a file does not count against the save's deadline, and the save has its own", async () => {
    // Its own company: what it saves is dated by the moved clock.
    const sender = await signUpVerified();
    const estate = (await sender.agent.post("/api/v1/estates").send({ name: `Slow Upload Gardens ${crypto.randomBytes(2).toString("hex")}` })).body.data.estate;
    const signedIn = await request(app).post("/api/v1/auth/login").send({ email: sender.email, password: PASSWORD });
    const cookies = ((signedIn.headers["set-cookie"] as unknown as string[]) ?? []).map((cookie) => cookie.split(";")[0]).join("; ");
    const seen: { atStart?: boolean; later?: boolean } = {};
    const uploadSheet = importBatchService.uploadSheet.bind(importBatchService);
    vi.spyOn(importBatchService, "uploadSheet").mockImplementation(async (...args) => {
      seen.atStart = requestContext.deadlinePassed();
      const saved = await uploadSheet(...args);
      pass(config.http.writeDeadlineMs + 1);
      seen.later = requestContext.deadlinePassed();
      return saved;
    });
    // The request has reached the server, and its clock has started.
    let arrived: () => void;
    const reached = new Promise<void>((resolve) => (arrived = resolve));
    const run = requestContext.run.bind(requestContext);
    vi.spyOn(requestContext, "run").mockImplementation((context, fn) => {
      arrived();
      return run(context, fn);
    });
    const server = app.listen(0);
    try {
      const { port } = server.address() as AddressInfo;
      const csv = Buffer.from("Name,Phone,Amount,Date\nBola Ade,08039876543,250000,03/02/2026\n");
      const status = await new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            port,
            method: "POST",
            path: `/api/v1/imports?estateId=${estate.id}&kind=sheet&name=slow.csv`,
            headers: { "Content-Type": "application/octet-stream", "Content-Length": csv.length, Cookie: cookies, [KEY]: key() },
          },
          (res) => {
            res.resume();
            res.on("end", () => resolve(res.statusCode ?? 0));
          }
        );
        req.on("error", reject);
        req.write(csv.subarray(0, 10));
        // The rest of the file comes after the deadline (a phone on a slow line).
        void reached.then(() => {
          pass(config.http.writeDeadlineMs + 1);
          req.end(csv.subarray(10));
        });
      });
      expect(status).toBe(201);
      expect(seen).toEqual({ atStart: false, later: true });
      await importJobs.drain();
    } finally {
      server.close();
    }
  });
});

describe("signed-out actions repeated", () => {
  it("sign-up sent twice with the same key: the second gets the same 'enter the code', not 'account exists'", async () => {
    const agent = newAgent();
    const email = uniqueEmail("repeat");
    const k = key();
    const first = await signUp(agent, { email }).set(KEY, k);
    expect(first.status, first.body.description).toBe(201);
    const again = await signUp(agent, { email }).set(KEY, k);
    expect(again.status, again.body.description).toBe(201);
    expect(again.body.message).toBe(MessageResponse.VerifyEmail);
    expect(await User.countDocuments({ email }).setOptions({ unscoped: UnscopedReason.EmailUniquenessCheck })).toBe(1);
  });

  it("sign-up with the same key for another email is a separate sign-up", async () => {
    const k = key();
    expect((await signUp(newAgent(), { email: uniqueEmail("a") }).set(KEY, k)).status).toBe(201);
    expect((await signUp(newAgent(), { email: uniqueEmail("b") }).set(KEY, k)).status).toBe(201);
  });

  it("verifying the email again with the same code soon after signs the person in", async () => {
    const agent = newAgent();
    const email = uniqueEmail("verify");
    const signedUp = await signUp(agent, { email });
    expect(signedUp.status).toBe(201);
    const { code } = (await latestEmail(email))!;
    expect((await agent.post("/api/v1/auth/verify-email").send({ email, otp: code })).status).toBe(200);

    // The browser that signed up, without the answer that signed it in. From
    // any other, the code alone isn't enough (whosePassword.test.ts).
    const browser = newAgent();
    const signUpCookie = `${CookieName.SignUp}=${cookieFrom(signedUp, CookieName.SignUp)}`;
    const again = await browser.post("/api/v1/auth/verify-email").set("Cookie", signUpCookie).send({ email, otp: code });
    expect(again.status, again.body.description).toBe(200);
    expect(cookieFrom(again, CookieName.AccessToken)).toBeTruthy();
    expect((await browser.get("/api/v1/auth/me")).status).toBe(200);
  });

  it("a wrong code after verifying doesn't say that the email is verified, and signs nobody in", async () => {
    const agent = newAgent();
    const email = uniqueEmail("verify");
    await signUp(agent, { email });
    const { code } = (await latestEmail(email))!;
    await agent.post("/api/v1/auth/verify-email").send({ email, otp: code });
    const wrong = await newAgent().post("/api/v1/auth/verify-email").send({ email, otp: code === "000000" ? "111111" : "000000" });
    expect(wrong.status).toBe(400);
    expect(wrong.body.description).not.toMatch(/already|verified/i);
    expect(cookieFrom(wrong, CookieName.AccessToken)).toBeFalsy();
  });

  it("accepting an invitation again soon after, with the same password, signs the person in", async () => {
    const email = uniqueEmail("invitee");
    expect((await owner.post("/api/v1/invitations").send({ email, role: Role.SalesRep, permissions: [] })).status).toBe(201);
    const token = await invitationTokenFor(email);
    const body = { token, firstName: "Ngozi", lastName: "Eze", password: PASSWORD, confirmPassword: PASSWORD };
    const first = await newAgent().post("/api/v1/invitations/accept").send(body);
    expect(first.status, first.body.description).toBe(201);

    // The page reloads: the link still opens the form.
    const opened = await newAgent().get(`/api/v1/invitations/accept/${token}`);
    expect(opened.status, opened.body.description).toBe(200);
    expect(opened.body.data.invitation.accepted).toBe(true);

    const browser = newAgent();
    const again = await browser.post("/api/v1/invitations/accept").send(body);
    expect(again.status, again.body.description).toBe(201);
    expect(again.body.data.user.id).toBe(first.body.data.user.id);
    expect((await browser.get("/api/v1/auth/me")).status).toBe(200);
    expect(await User.countDocuments({ email }).setOptions({ unscoped: UnscopedReason.EmailUniquenessCheck })).toBe(1);

    const wrong = await newAgent().post("/api/v1/invitations/accept").send({ ...body, password: "Wr0ng!Passw0rd", confirmPassword: "Wr0ng!Passw0rd" });
    expect(wrong.status).toBe(410);
    expect(cookieFrom(wrong, CookieName.AccessToken)).toBeFalsy();
  });
});

describe("decisions repeated", () => {
  it("accepting the same AI suggestion again returns success; the opposite decision is still refused", async () => {
    const { estateId } = await activeEstate(owner, `Repeat Estate ${crypto.randomBytes(2).toString("hex")}`);
    const [first, second] = (await suggest(owner, estateId)).body.data.suggestions as { id: string }[];
    expect((await owner.patch(`/api/v1/ai/suggestions/${first.id}/accept`).send({})).status).toBe(200);
    const again = await owner.patch(`/api/v1/ai/suggestions/${first.id}/accept`).send({});
    expect(again.status, again.body.description).toBe(200);
    expect(again.body.data.suggestion.status).toBe("accepted");
    expect((await owner.patch(`/api/v1/ai/suggestions/${first.id}/reject`)).status).toBe(409);

    expect((await owner.patch(`/api/v1/ai/suggestions/${second.id}/reject`)).status).toBe(200);
    expect((await owner.patch(`/api/v1/ai/suggestions/${second.id}/reject`)).status).toBe(200);
    expect((await owner.patch(`/api/v1/ai/suggestions/${second.id}/accept`).send({})).status).toBe(409);
  });

  it("abandoning an import that is already abandoned returns success", async () => {
    const estate = (await owner.post("/api/v1/estates").send({ name: `Abandon Gardens ${crypto.randomBytes(2).toString("hex")}` })).body.data.estate;
    const csv = Buffer.from("Name,Phone,Amount,Date\nAda Obi,08031234567,100000,01/02/2026\n");
    const uploaded = await owner.post("/api/v1/imports").query({ estateId: estate.id, kind: "sheet", name: "abandon.csv" }).set("Content-Type", "application/octet-stream").send(csv);
    expect(uploaded.status, uploaded.body.description).toBe(201);
    const id = uploaded.body.data.batch.id;
    await importJobs.drain();
    expect((await owner.post(`/api/v1/imports/${id}/abandon`)).status).toBe(200);
    const again = await owner.post(`/api/v1/imports/${id}/abandon`);
    expect(again.status, again.body.description).toBe(200);
    expect(again.body.data.batch.status).toBe("abandoned");
  });
});

describe("recording the same payment twice without the key (the page was reloaded)", () => {
  it("is held back as a possible duplicate until the person confirms it", async () => {
    const buyer = (await owner.post("/api/v1/buyers").send(buyerBody())).body.data.buyer;
    const body = { buyerId: buyer.id, amountMinor: 50_000_000, paidAt: today(), method: "bank_transfer", reference: "TRF-5521" };
    const first = await owner.post("/api/v1/payments").set(KEY, key()).send(body);
    expect(first.status, first.body.description).toBe(201);

    const again = await owner.post("/api/v1/payments").set(KEY, key()).send(body);
    expect(again.status).toBe(409);
    expect(again.body.message).toBe(MessageResponse.PossibleDuplicate);
    expect(again.body.data.existingPayment.id).toBe(first.body.data.payment.id);
    expect(await inOrg(() => PaymentState.countDocuments({ currentBuyerId: buyer.id }))).toBe(1);

    const confirmed = await owner.post("/api/v1/payments").set(KEY, key()).send({ ...body, confirmDuplicate: true });
    expect(confirmed.status, confirmed.body.description).toBe(201);
    expect(await inOrg(() => PaymentState.countDocuments({ currentBuyerId: buyer.id }))).toBe(2);
  });

  it("a different reference or amount is not held back", async () => {
    const buyer = (await owner.post("/api/v1/buyers").send(buyerBody())).body.data.buyer;
    const body = { buyerId: buyer.id, amountMinor: 20_000_000, paidAt: today(), method: "bank_transfer", reference: "TRF-1" };
    expect((await owner.post("/api/v1/payments").set(KEY, key()).send(body)).status).toBe(201);
    expect((await owner.post("/api/v1/payments").set(KEY, key()).send({ ...body, reference: "TRF-2" })).status).toBe(201);
    expect((await owner.post("/api/v1/payments").set(KEY, key()).send({ ...body, amountMinor: 20_000_100 })).status).toBe(201);
  });
});

describe("Estapath AI suggestions with a key", () => {
  it("suggest-questions sent twice with the same key runs the AI and records the cost once", async () => {
    const { estateId } = await activeEstate(owner, `Keyed Estate ${crypto.randomBytes(2).toString("hex")}`);
    const before = await inOrg(() => AiRun.countDocuments());
    const k = key();
    const first = await owner.post(`/api/v1/ai/estates/${estateId}/suggest-questions`).set(KEY, k);
    expect(first.status, first.body.description).toBe(201);
    const again = await owner.post(`/api/v1/ai/estates/${estateId}/suggest-questions`).set(KEY, k);
    expect(again.status, again.body.description).toBe(201);
    expect(again.headers["idempotent-replayed"]).toBe("true");
    expect(again.body.data.suggestions.map((s: { id: string }) => s.id)).toEqual(first.body.data.suggestions.map((s: { id: string }) => s.id));
    const runs = await inOrg(() => AiRun.find().sort({ createdAt: -1 }).lean());
    expect(runs.length - before).toBe(1);
    expect(await inOrg(() => AiSuggestion.countDocuments({ aiRunId: runs[0]._id }))).toBe(first.body.data.suggestions.length);
  });

  it("suggest-questions without a key is refused and runs nothing", async () => {
    const { estateId } = await activeEstate(owner, `Unkeyed Estate ${crypto.randomBytes(2).toString("hex")}`);
    const before = await inOrg(() => AiRun.countDocuments());
    const res = await owner.post(`/api/v1/ai/estates/${estateId}/suggest-questions`).unset(KEY);
    expect(res.status).toBe(400);
    expect(await inOrg(() => AiRun.countDocuments())).toBe(before);
  });
});
