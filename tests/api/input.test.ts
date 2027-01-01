import { Types } from "mongoose";
import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import app from "../../src/app";
import { Permission, Role } from "../../src/user/enum";
import { PASSWORD, inviteSalesRep, newAgent, signUpVerified, signedInPlatformAdmin } from "../helpers/api";
import { IListedRoute } from "../helpers/interface";
import { requestContext } from "../../src/utils/requestContext";
import { LinkClick } from "../../src/trackedLink/entity";

// P1-SEC: every route validates its body, query and params, refuses unknown
// keys, and never lets a MongoDB operator through.

// Every route the app serves, read from Express's own router stack, so a new
// route is covered without editing this file.
const listRoutes = (): IListedRoute[] => {
  const routes: IListedRoute[] = [];
  for (const mount of (app as any).router.stack) {
    if (!mount.handle?.stack) continue;
    for (const layer of mount.handle.stack) {
      if (!layer.route) continue;
      for (const method of Object.keys(layer.route.methods)) {
        routes.push({ method, path: `${mount.rawPath}${layer.route.path === "/" ? "" : layer.route.path}` });
      }
    }
  }
  return routes;
};

const fillParams = (path: string) =>
  path
    .replace(":id", String(new Types.ObjectId()))
    .replace(":noteId", String(new Types.ObjectId()))
    .replace(":linkId", String(new Types.ObjectId()))
    .replace(":token", "t".repeat(40));

// The public short link is the one route that ignores unknown query keys:
// ad platforms add their own (fbclid, ttclid …). It reads only utm_* strings
// and its slug; tests/api/campaigns.test.ts and the case below cover it.
const isShortLink = (path: string) => path.endsWith("/:slug");
// So does Google's return: Google adds its own (scope, authuser, prompt …).
// It reads four, and always answers with a move to our own page, never with
// what it was sent (19 §D2; tests/api/googleSignIn.test.ts, and below).
const isGoogleReturn = (path: string) => path.endsWith("/auth/google/return");

const OPERATORS = [{ $gt: "" }, { $ne: null }];

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Every field of a body, nested ones too: ["name"], ["location", "city"] …
const fieldPaths = (body: Record<string, unknown>, prefix: string[] = []): string[][] =>
  Object.entries(body).flatMap(([key, value]) =>
    isPlainObject(value) ? [[...prefix, key], ...fieldPaths(value, [...prefix, key])] : [[...prefix, key]]
  );

// A copy of the body with one field (at any depth) replaced.
const withValueAt = (body: Record<string, unknown>, [key, ...rest]: string[], value: unknown): Record<string, unknown> => ({
  ...body,
  [key]: rest.length ? withValueAt(body[key] as Record<string, unknown>, rest, value) : value,
});

const PLAN = { name: "Op plan", depositType: "fixed", depositMinor: 100, instalmentCount: 6, instalmentAmountRule: "fixed_amount", instalmentAmountMinor: 100 };
const BUYER = { name: "Op Buyer", source: "referral", locationType: "in_country", city: "Lekki", budgetMinMinor: 100, budgetMaxMinor: 200, interests: { unitTypes: ["plot"], notes: "Op" }, preferredChannel: "whatsapp", notes: "Op" };
const CAMPAIGN = { name: "Op campaign", platform: "tiktok", destinationChannel: "whatsapp", destinationPhone: "0803 100 2000", prefilledMessage: "Hi", leadCaptureMethod: "qr_code" };
const UNIT = { label: "Op 1", type: "plot", size: { value: 500, unit: "sqm" }, priceMinor: 500_000_000 };

let owner: TestAgent;
let admin: TestAgent;
let repId: string;
let orgId: string;
let estateId: string;
let unitId: string;
let planId: string;
let versionId: string;
let buyerId: string;
let campaignId: string;
let linkId: string;
let inspectionId: string;
let saleId: string;
let saleUnitId: string;
let paymentId: string;

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = account.organization.id;
  repId = (await inviteSalesRep(owner)).user.id;
  admin = (await signedInPlatformAdmin()).agent;
  estateId = (await owner.post("/api/v1/estates").send({ name: "Operator Test Estate" })).body.data.estate.id;
  unitId = (await owner.post("/api/v1/units").send({ estateId, ...UNIT })).body.data.unit.id;
  planId = (await owner.post("/api/v1/payment-plans").send({ estateId, ...PLAN })).body.data.paymentPlan.id;
  versionId = (await owner.post("/api/v1/property-info").send({ estateId })).body.data.version.id;
  buyerId = (await owner.post("/api/v1/buyers").send({ ...BUYER, phone: "0803 777 0001" })).body.data.buyer.id;
  campaignId = (await owner.post("/api/v1/campaigns").send({ ...CAMPAIGN, refCode: "OP-01" })).body.data.campaign.id;
  linkId = (await owner.post(`/api/v1/campaigns/${campaignId}/links`).send({ label: "Op link" })).body.data.link.id;
  inspectionId = (
    await owner.post("/api/v1/inspections").send({ buyerId, estateId, type: "physical", scheduledAt: new Date(Date.now() + 86_400_000).toISOString() })
  ).body.data.inspection.id;
  const saleBuyerId = (await owner.post("/api/v1/buyers").send({ ...BUYER, name: "Op Sale Buyer", phone: "0803 777 0003" })).body.data.buyer.id;
  const soldUnitId = (await owner.post("/api/v1/units").send({ estateId, ...UNIT, label: "Op sold" })).body.data.unit.id;
  saleUnitId = (await owner.post("/api/v1/units").send({ estateId, ...UNIT, label: "Op for sale" })).body.data.unit.id;
  saleId = (
    await owner
      .post("/api/v1/sales")
      .set("Idempotency-Key", "op-test-sale-key-0001")
      .send({ buyerId: saleBuyerId, unitId: soldUnitId, saleDate: "2026-12-01", firstDueDate: "2027-01-01", paymentPlanId: planId })
  ).body.data.sale.id;
  paymentId = (
    await owner
      .post("/api/v1/payments")
      .set("Idempotency-Key", "op-test-payment-key-01")
      .send({ amountMinor: 100, paidAt: "2026-12-01", method: "bank_transfer", buyerId: saleBuyerId })
  ).body.data.payment.id;
});

// Platform routes run as a platform admin, all others as a signed-in owner,
// so each request gets past sign-in checks to its validator.
const agentFor = (path: string) => (path.startsWith("/api/v1/platform-admin") ? admin : owner);

const send = (agent: TestAgent, method: string, path: string) =>
  (agent as unknown as Record<string, (url: string) => ReturnType<TestAgent["get"]>>)[method](path);

describe("every route validates its input", () => {
  it("finds the routes (sanity check)", () => {
    expect(listRoutes().length).toBeGreaterThan(30);
  });

  it("refuses an unknown query key on every route", async () => {
    const failures: string[] = [];
    for (const { method, path } of listRoutes().filter((route) => !isShortLink(route.path) && !isGoogleReturn(route.path))) {
      const res = await send(agentFor(path), method, `${fillParams(path)}?unexpected=1`);
      if (res.status !== 400) failures.push(`${method.toUpperCase()} ${path}: ${res.status}`);
    }
    expect(failures).toEqual([]);
  });

  it("Google's return takes unknown query keys, and passes none of them on", async () => {
    for (const query of ["unexpected=1", "scope=openid&authuser=0&prompt=consent", "state[$ne]=x&code[$gt]=", "state=a&state=b", "redirectTo=https://evil.example"]) {
      const res = await owner.get(`/api/v1/auth/google/return?${query}`).redirects(0);
      expect([res.status, new URL(res.headers.location).pathname + new URL(res.headers.location).search], query).toEqual([303, "/google"]);
    }
  });

  it("refuses an unknown body key on every route that writes", async () => {
    const failures: string[] = [];
    for (const { method, path } of listRoutes().filter((r) => r.method !== "get")) {
      const res = await send(agentFor(path), method, fillParams(path)).send({ unexpected: 1 });
      if (res.status !== 400) failures.push(`${method.toUpperCase()} ${path}: ${res.status}`);
    }
    expect(failures).toEqual([]);
  });

  it("refuses a bracketed query operator", async () => {
    const res = await admin.get("/api/v1/platform-admin/organizations?search[$ne]=x");
    expect(res.status).toBe(400);
    for (const query of ["search[$ne]=x", "stage[$ne]=lost", "assignedUserId[$ne]=x", "search[$regex]=.*", "enquiredFrom[$gt]=2000-01-01", "enquiredFrom=yesterday"]) {
      expect((await owner.get(`/api/v1/buyers?${query}`)).status, query).toBe(400);
    }
    expect((await owner.get("/api/v1/campaigns?status[$ne]=ended")).status).toBe(400);
    expect((await owner.get("/api/v1/inspections?buyerId[$ne]=x")).status).toBe(400);
    for (const query of ["search[$regex]=.*", "stage[$ne]=lost", "unassigned[$ne]=false", "enquiredFrom[$lt]=2030-01-01"]) {
      expect((await owner.get(`/api/v1/exports/buyers?${query}`)).status, query).toBe(400);
    }
    expect((await owner.get("/api/v1/dashboard?stage[$ne]=lost")).status).toBe(400);
    expect((await owner.get(`/api/v1/sales?buyerId[$ne]=${buyerId}`)).status).toBe(400);
    expect((await owner.get("/api/v1/payments?list[$ne]=x")).status).toBe(400);
    expect((await owner.get(`/api/v1/sales/${saleId}/position?asOf[$gt]=`)).status).toBe(400);
    expect((await owner.get("/api/v1/collections?overdueSince[$lt]=2030-01-01")).status).toBe(400);
    for (const query of ["from[$gt]=2026-01-01", "to[$ne]=x", "from=2026-01-01&to[$lt]=2026-02-01"]) {
      expect((await owner.get(`/api/v1/exports/payments?${query}`)).status, query).toBe(400);
    }
    expect((await owner.get("/api/v1/exports/sales?buyerId[$ne]=x")).status).toBe(400);
  });

  it("the short link treats operators in its address as nothing: no lookup by operator, no object stored", async () => {
    const campaignId = (await owner.post("/api/v1/campaigns").send(CAMPAIGN)).body.data.campaign.id;
    const slug = (await owner.post(`/api/v1/campaigns/${campaignId}/links`).send({ label: "Op link" })).body.data.link.slug;
    for (const path of ["/l/[$ne]=x", "/l/%7B%22%24ne%22%3Anull%7D", `/l/${slug}?slug[$ne]=x`]) {
      const res = await newAgent().get(path);
      expect([302, 404], path).toContain(res.status);
    }
    const res = await newAgent().get(`/l/${slug}?utm_source[$ne]=x&utm_medium=qr`);
    expect(res.status).toBe(302);
    const clicks = await requestContext.runInOrganization(new Types.ObjectId(orgId), async () => await LinkClick.find({ campaignId }).lean());
    expect(clicks.every((click) => typeof click.utm?.source !== "object")).toBe(true);
    expect(clicks.some((click) => click.utm?.medium === "qr")).toBe(true);
  });
});

describe("MongoDB operators in any field are refused, never matched", () => {
  // A valid body for each auth, team and platform route; each field in turn
  // is replaced by an operator object.
  const cases = () => [
    {
      route: "POST /api/v1/auth/sign-up",
      body: {
        organizationName: "Op Test",
        country: "NG",
        currency: "NGN",
        timezone: "Africa/Lagos",
        firstName: "Ada",
        lastName: "Obi",
        email: "op@example.com",
        password: PASSWORD,
        confirmPassword: PASSWORD,
      },
    },
    { route: "POST /api/v1/auth/verify-email", body: { email: "op@example.com", otp: "123456" } },
    { route: "POST /api/v1/auth/resend-otp", body: { email: "op@example.com" } },
    { route: "POST /api/v1/auth/login", body: { email: "op@example.com", password: PASSWORD } },
    { route: "POST /api/v1/auth/request-password-reset", body: { email: "op@example.com" } },
    {
      route: "POST /api/v1/auth/reset-password",
      body: { email: "op@example.com", otp: "123456", newPassword: PASSWORD, confirmPassword: PASSWORD },
    },
    { route: `PATCH /api/v1/users/${repId}/role`, body: { role: Role.SalesRep } },
    { route: `PATCH /api/v1/users/${repId}/permissions`, body: { permissions: [Permission.RecordPayments] } },
    {
      route: "POST /api/v1/invitations",
      body: { email: "op-invite@example.com", firstName: "Op", role: Role.SalesRep, permissions: [] },
    },
    {
      route: "POST /api/v1/invitations/accept",
      body: { token: "t".repeat(40), firstName: "Op", lastName: "Test", password: PASSWORD, confirmPassword: PASSWORD },
    },
    { route: "PATCH /api/v1/organizations/current", body: { name: "Op Co", currency: "NGN", timezone: "Africa/Lagos" } },
    {
      route: "POST /api/v1/support-access/grants",
      body: { platformAdminId: String(new Types.ObjectId()), reason: "Checking", durationHours: 1 },
    },
    { route: "POST /api/v1/platform-admin/auth/login", body: { email: "op@example.com", password: PASSWORD } },
    {
      route: "POST /api/v1/platform-admin/organizations",
      body: { name: "Op Co", country: "NG", currency: "NGN", timezone: "Africa/Lagos", ownerEmail: "op@example.com", ownerFirstName: "Op" },
    },
    { route: `PATCH /api/v1/platform-admin/organizations/${orgId}/suspend`, body: { reason: "Op test" } },
    // Phase 2
    { route: "POST /api/v1/estates", body: { name: "Op Estate", location: { region: "Lagos", city: "Lekki" }, description: "Op" } },
    { route: `PATCH /api/v1/estates/${estateId}`, body: { name: "Op Estate 2", location: { city: "Lekki" }, description: "Op" } },
    { route: "POST /api/v1/units", body: { estateId, ...UNIT, label: "Op 2" } },
    { route: `PATCH /api/v1/units/${unitId}`, body: { ...UNIT, label: "Op 3" } },
    { route: `PATCH /api/v1/units/${unitId}/status`, body: { status: "reserved" } },
    { route: "POST /api/v1/payment-plans", body: { estateId, ...PLAN, name: "Op plan 2" } },
    { route: `PATCH /api/v1/payment-plans/${planId}`, body: { ...PLAN, name: "Op plan 3" } },
    { route: `PATCH /api/v1/payment-plans/${planId}/active`, body: { isActive: false } },
    { route: "POST /api/v1/property-info", body: { estateId } },
    {
      route: `PATCH /api/v1/property-info/${versionId}`,
      body: {
        content: {
          prices: [],
          inspection: { days: [], times: "10am", meetingPoint: "Gate", videoAvailable: false },
          faqs: [{ question: "Q", answer: "A" }],
          locationDescription: "Near the road",
        },
      },
    },
    // Phase 3
    { route: "POST /api/v1/buyers", body: { ...BUYER, name: "Op Buyer 2", phone: "0803 777 0002", stage: "contacted", nextAction: "Call", nextActionAt: "2030-01-01T09:00:00.000Z", assignedUserId: repId } },
    { route: `PATCH /api/v1/buyers/${buyerId}`, body: { ...BUYER, phone: "0803 777 0001" } },
    { route: `PATCH /api/v1/buyers/${buyerId}/stage`, body: { stage: "lost", lostReason: "price", lostNote: "Op" } },
    { route: `PATCH /api/v1/buyers/${buyerId}/assignment`, body: { assignedUserId: repId } },
    { route: `PATCH /api/v1/buyers/${buyerId}/next-action`, body: { nextAction: "Call", nextActionAt: "2030-01-01T09:00:00.000Z" } },
    { route: `PATCH /api/v1/buyers/${buyerId}/switches`, body: { salesAutomation: true } },
    { route: `POST /api/v1/buyers/${buyerId}/notes`, body: { body: "Op note" } },
    { route: "POST /api/v1/campaigns", body: { ...CAMPAIGN, name: "Op campaign 2", refCode: "OP-02", estateId, assignedUserId: repId, adSpendMinor: 100, startDate: "2026-12-01", endDate: "2026-12-31" } },
    { route: `PATCH /api/v1/campaigns/${campaignId}`, body: { ...CAMPAIGN, estateId, adSpendMinor: 100 } },
    { route: `PATCH /api/v1/campaigns/${campaignId}/status`, body: { status: "paused" } },
    { route: `POST /api/v1/campaigns/${campaignId}/links`, body: { label: "Op link", adId: "123", utm: { source: "op", medium: "op" } } },
    { route: `PATCH /api/v1/campaigns/${campaignId}/links/${linkId}/status`, body: { status: "disabled" } },
    { route: "POST /api/v1/campaigns/detect", body: { text: "[ref OP-01]" } },
    { route: "POST /api/v1/inspections", body: { buyerId, estateId, unitId, type: "physical", scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), handledByUserId: repId } },
    { route: `PATCH /api/v1/inspections/${inspectionId}`, body: { estateId, unitId, type: "video", scheduledAt: new Date(Date.now() + 86_400_000).toISOString(), handledByUserId: repId } },
    {
      route: `PATCH /api/v1/inspections/${inspectionId}/status`,
      body: { status: "completed", outcome: { interestLevel: "high", objections: ["Op"], notes: "Op", unitIdsOfInterest: [unitId], nextAction: "Op", nextActionAt: "2030-01-01T09:00:00.000Z" } },
    },
    { route: `PATCH /api/v1/buyers/${buyerId}/campaign`, body: { campaignId, capturedVia: "manual" } },
    // Phase 4
    { route: "POST /api/v1/sales/preview", body: { buyerId, unitId: saleUnitId, priceMinor: 100, saleDate: "2026-12-01", firstDueDate: "2027-01-01", terms: { ...PLAN, name: "Op terms" } } },
    { route: "POST /api/v1/sales", body: { buyerId, unitId: saleUnitId, saleDate: "2026-12-01", firstDueDate: "2027-01-01", paymentPlanId: planId, applyUnapplied: true } },
    { route: `POST /api/v1/sales/${saleId}/plan-change/preview`, body: { priceMinor: 100, firstDueDate: "2027-01-01", paymentPlanId: planId } },
    { route: `POST /api/v1/sales/${saleId}/plan-change`, body: { priceMinor: 100, firstDueDate: "2027-01-01", terms: { ...PLAN, name: "Op terms" }, reason: "Op reason" } },
    { route: `POST /api/v1/sales/${saleId}/cancel`, body: { reason: "Op reason", buyerStage: "lost", lostReason: "price" } },
    { route: `POST /api/v1/sales/${saleId}/apply-unapplied`, body: { expectedMinor: 100 } },
    {
      route: "POST /api/v1/payments",
      body: { amountMinor: 100, paidAt: "2026-12-01", method: "bank_transfer", reference: "Op", buyerId, saleId, senderName: "Op", senderBank: "Op", senderAccountLast4: "1234", receiptFileId: String(new Types.ObjectId()) },
    },
    { route: `POST /api/v1/payments/${paymentId}/confirm`, body: { supersedesEventId: String(new Types.ObjectId()), reason: "Op reason" } },
    { route: `POST /api/v1/payments/${paymentId}/reject`, body: { supersedesEventId: String(new Types.ObjectId()), reason: "Op reason" } },
    { route: `POST /api/v1/payments/${paymentId}/match`, body: { buyerId, saleId, supersedesEventId: String(new Types.ObjectId()), reason: "Op reason" } },
    { route: `POST /api/v1/payments/${paymentId}/reverse`, body: { amountMinor: 100, reason: "Op reason" } },
    {
      route: `POST /api/v1/payments/${paymentId}/refund`,
      body: { amountMinor: 100, method: "cash", payoutReference: "Op", paidOutAt: "2026-12-01", reason: "Op reason", fromInstalments: true },
    },
    { route: "PATCH /api/v1/organizations/current/settings", body: { requireDifferentVerifier: true } },
    {
      route: `POST /api/v1/buyers/${buyerId}/calls`,
      body: { direction: "outbound", outcome: "answered", startedAt: new Date(Date.now() - 60_000).toISOString(), durationSeconds: 60, notes: "Op" },
    },
  ];

  it("answers 400 for an operator in every field", async () => {
    const failures: string[] = [];
    for (const { route, body } of cases()) {
      const [method, path] = route.split(" ");
      for (const field of fieldPaths(body)) {
        for (const operator of OPERATORS) {
          const res = await send(agentFor(path), method.toLowerCase(), path).send(withValueAt(body, field, operator));
          if (res.status !== 400) failures.push(`${route} ${field.join(".")}=${JSON.stringify(operator)}: ${res.status}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("an operator as the email and password never signs anyone in", async () => {
    const res = await newAgent().post("/api/v1/auth/login").send({ email: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("the organisation is still active after the suspend attempts", async () => {
    expect((await owner.get("/api/v1/auth/me")).status).toBe(200);
  });
});
