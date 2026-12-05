import { describe, expect, it } from "vitest";
import { seedDemoData } from "../../src/scripts/seedDemo";
import { SEED_ORGANIZATIONS, SEED_PLATFORM_ADMINS } from "../../src/scripts/seedData";
import { Role } from "../../src/user/enum";
import { login, newAgent } from "../helpers/api";
import { scheduleGenerator } from "../../src/ledger/schedule";
import { zonedTime } from "../../src/utils/zonedTime";

const SEED_PASSWORD = "Seed!Passw0rd";

// P1-S8 seed and acceptance (spec §13): login works for each role.
describe("demo seed", () => {
  it("is idempotent", async () => {
    await seedDemoData(SEED_PASSWORD);
    await seedDemoData(SEED_PASSWORD);
    const owner = newAgent();
    await login(owner, SEED_ORGANIZATIONS[0].users[0].email, SEED_PASSWORD);
    const team = (await owner.get("/api/v1/users")).body.data.users;
    expect(team).toHaveLength(SEED_ORGANIZATIONS[0].users.length);
  });

  it.each(SEED_ORGANIZATIONS.flatMap((org) => org.users))("$email ($role) can sign in", async ({ email, role }) => {
    await seedDemoData(SEED_PASSWORD);
    const agent = newAgent();
    const res = await login(agent, email, SEED_PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe(role);
    expect((await agent.get("/api/v1/users")).status).toBe(role === Role.OwnerAdmin ? 200 : 403);
  });

  it.each(SEED_PLATFORM_ADMINS)("platform admin $email ($role) can sign in", async ({ email, role }) => {
    await seedDemoData(SEED_PASSWORD);
    const agent = newAgent();
    const res = await agent.post("/api/v1/platform-admin/auth/login").send({ email, password: SEED_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.admin.role).toBe(role);
    expect((await agent.get("/api/v1/platform-admin/organizations")).status).toBe(200);
  });

  // Phase 2 (spec §11): two estates with units, payment plans and approved
  // information, and one with a draft only; the AI read sees only the two.
  it("adds the demo estates once, with approved information on two of them", async () => {
    await seedDemoData(SEED_PASSWORD);
    await seedDemoData(SEED_PASSWORD);
    const owner = newAgent();
    await login(owner, SEED_ORGANIZATIONS[0].users[0].email, SEED_PASSWORD);
    const estates = (await owner.get("/api/v1/estates")).body.data.estates as {
      name: string;
      summary: { units: { total: number }; paymentPlans: number; propertyInfo: { approvedVersion: number | null; hasDraft: boolean } };
    }[];
    expect(estates.map((estate) => estate.name).sort()).toEqual(["Cedar Court", "Palm Grove Estate", "Riverside Gardens"]);
    const byName = Object.fromEntries(estates.map((estate) => [estate.name, estate.summary]));
    // 12 plots, plus the 6 the Phase 4 seed sells (A-9 to A-12, B-5, B-6).
    expect(byName["Palm Grove Estate"]).toMatchObject({ units: { total: 18 }, paymentPlans: 3, propertyInfo: { approvedVersion: 1, hasDraft: false } });
    expect(byName["Cedar Court"]).toMatchObject({ units: { total: 6 }, paymentPlans: 1, propertyInfo: { approvedVersion: 1, hasDraft: false } });
    expect(byName["Riverside Gardens"]).toMatchObject({ units: { total: 3 }, propertyInfo: { approvedVersion: null, hasDraft: true } });

    // The second organisation has none.
    const second = newAgent();
    await login(second, SEED_ORGANIZATIONS[1].users[0].email, SEED_PASSWORD);
    expect((await second.get("/api/v1/estates")).body.data.estates).toEqual([]);
  });
});

// Phase 3 (spec §11): campaigns and 20 buyers across the stages, two reps,
// added once; reps see only theirs.
describe("demo buyers and campaigns", () => {
  it("adds three campaigns with a link each and 20 buyers across the stages, once", async () => {
    await seedDemoData(SEED_PASSWORD);
    await seedDemoData(SEED_PASSWORD);
    const owner = newAgent();
    await login(owner, SEED_ORGANIZATIONS[0].users[0].email, SEED_PASSWORD);

    const campaigns = (await owner.get("/api/v1/campaigns")).body.data.campaigns as { refCode: string; id: string; counts?: unknown }[];
    expect(campaigns.map((campaign) => campaign.refCode).sort()).toEqual(["FB-01", "IG-01", "TK-01"]);
    for (const campaign of campaigns) {
      expect((await owner.get(`/api/v1/campaigns/${campaign.id}/links`)).body.data.links).toHaveLength(1);
    }

    const list = (await owner.get("/api/v1/buyers?limit=100")).body.data;
    // Phase 3's 20 buyers, plus Phase 4's 7 with money (3 paying, 2 fully
    // paid, 1 lost after a cancelled sale, 1 in negotiation with money held).
    expect(list.counts.total).toBe(27);
    expect(list.counts).toMatchObject({
      enquiry: 4,
      contacted: 3,
      qualified: 3,
      inspection_scheduled: 3,
      inspection_completed: 2,
      negotiation: 4,
      purchased: 0,
      paying_instalments: 3,
      fully_paid: 2,
      lost: 3,
    });

    // Each rep sees only their own; both have some.
    for (const email of [SEED_ORGANIZATIONS[0].users[1].email, SEED_ORGANIZATIONS[0].users[2].email]) {
      const rep = newAgent();
      await login(rep, email, SEED_PASSWORD);
      const mine = (await rep.get("/api/v1/buyers?limit=100")).body.data.buyers as { assignedUser?: { id: string } }[];
      expect(mine.length).toBeGreaterThan(4);
      const me = (await rep.get("/api/v1/auth/me")).body.data.user.id;
      expect(mine.every((buyer) => buyer.assignedUser?.id === me)).toBe(true);
    }

    // History: a buyer at Inspection completed has the inspection and its outcome.
    const halima = (list.buyers as { id: string; name: string }[]).find((buyer) => buyer.name === "Halima Musa")!;
    const inspections = (await owner.get(`/api/v1/inspections?buyerId=${halima.id}`)).body.data.inspections;
    expect(inspections).toHaveLength(1);
    expect(inspections[0]).toMatchObject({ status: "completed", outcome: { interestLevel: "high" } });
    const timeline = (await owner.get(`/api/v1/buyers/${halima.id}/timeline`)).body.data.events as { eventType?: string }[];
    expect(timeline.map((event) => event.eventType)).toEqual(expect.arrayContaining(["buyer_created", "inspection_scheduled", "inspection_status_changed", "stage_changed"]));

    // The second organisation has none.
    const second = newAgent();
    await login(second, SEED_ORGANIZATIONS[1].users[0].email, SEED_PASSWORD);
    expect((await second.get("/api/v1/buyers")).body.data.counts.total).toBe(0);
  });
});

// Phase 4 (spec §11): sales in every state and payments in every status,
// each checked against the figures worked out by hand in seedSales.data.ts.
describe("the Phase 4 seed", () => {
  const M = 1_000_000 * 100;
  const K = 1_000 * 100;
  const today = () => zonedTime.calendarDate(new Date(), "Africa/Lagos");

  const signedInOwner = async () => {
    await seedDemoData(SEED_PASSWORD);
    await seedDemoData(SEED_PASSWORD);
    const owner = newAgent();
    await login(owner, SEED_ORGANIZATIONS[0].users[0].email, SEED_PASSWORD);
    return owner;
  };
  const buyerNamed = async (owner: ReturnType<typeof newAgent>, name: string) => {
    const buyers = (await owner.get(`/api/v1/buyers?search=${encodeURIComponent(name)}`)).body.data.buyers as { id: string; name: string; stage: string }[];
    const buyer = buyers.find((row) => row.name === name);
    expect(buyer, name).toBeDefined();
    return buyer!;
  };
  const salesOf = async (owner: ReturnType<typeof newAgent>, name: string) => {
    const buyer = await buyerNamed(owner, name);
    const res = await owner.get(`/api/v1/sales?buyerId=${buyer.id}`);
    return { buyer, sales: res.body.data.sales as Record<string, any>[], unappliedMinor: res.body.data.unappliedMinor as number };
  };

  it("adds every case once, with each sale's figures as worked out by hand", async () => {
    const owner = await signedInOwner();

    const onTime = await salesOf(owner, "Bola Adebayo");
    expect(onTime.buyer.stage).toBe("paying_instalments");
    expect(onTime.sales).toHaveLength(1);
    expect(onTime.sales[0]).toMatchObject({ status: "on_track", unit: { label: "A-9" }, figures: { paidMinor: 5_375 * K, balanceMinor: 9_625 * K, overdueMinor: 0 } });

    const part = await salesOf(owner, "Emeka Nwachukwu");
    expect(part.sales[0]).toMatchObject({ status: "on_track", figures: { paidMinor: 5 * M, balanceMinor: 10 * M, overdueMinor: 0, nextDueMinor: 375 * K } });
    expect(part.sales[0].instalments[1]).toMatchObject({ state: "part_paid", paidMinor: 500 * K, owedMinor: 375 * K });

    // Instalments 1–12 fall due monthly from 2 months ago; those before today are overdue.
    const late = await salesOf(owner, "Sola Martins");
    const firstDue = scheduleGenerator.addMonths(today(), -2);
    const overdueCount = Array.from({ length: 12 }, (_, k) => scheduleGenerator.addMonths(firstDue, k)).filter((due) => due < today()).length;
    expect(late.sales[0]).toMatchObject({
      status: "overdue",
      figures: { paidMinor: 4_500 * K, balanceMinor: 10_500 * K, reversedMinor: 875 * K, overdueMinor: overdueCount * 875 * K, overdueCount },
    });

    const credit = await salesOf(owner, "Kunle Adeyemi");
    expect(credit.buyer.stage).toBe("fully_paid");
    expect(credit.sales[0]).toMatchObject({ status: "fully_paid", figures: { balanceMinor: 0, creditMinor: 500 * K, isFullyPaid: true } });

    const full = await salesOf(owner, "Grace Okon");
    expect(full.sales[0]).toMatchObject({ status: "fully_paid", plan: { name: "Outright" }, figures: { paidMinor: 18_500 * K, balanceMinor: 0 } });

    const cancelled = await salesOf(owner, "Musa Danjuma");
    expect(cancelled.buyer.stage).toBe("lost");
    expect(cancelled.sales[0]).toMatchObject({ status: "cancelled", isActive: false, figures: { refundedMinor: 5_550 * K } });

    const held = await salesOf(owner, "Rita Ugo");
    expect(held.sales).toEqual([]);
    expect(held.unappliedMinor).toBe(1 * M);
  });

  it("has a payment in every status, the pending one with its receipt, and one unmatched", async () => {
    const owner = await signedInOwner();
    const statusOf = async (name: string) => {
      const { sales } = await salesOf(owner, name);
      const payments = (await owner.get(`/api/v1/sales/${sales[0].id}/payments`)).body.data.payments as Record<string, any>[];
      return Object.fromEntries(payments.map((payment) => [payment.reference, payment]));
    };
    const onTime = await statusOf("Bola Adebayo");
    expect(onTime["SEED-ONTIME-1"].status).toBe("confirmed");
    expect(onTime["SEED-ONTIME-2"].status).toBe("confirmed");
    const history = (await owner.get(`/api/v1/payments/${onTime["SEED-ONTIME-2"].id}`)).body.data.events as { type: string }[];
    expect(history.map((event) => event.type)).toEqual(["matched", "verification_rejected", "verification_confirmed"]);

    const late = await statusOf("Sola Martins");
    expect(late["SEED-LATE-2"].status).toBe("reversed");
    expect(late["SEED-LATE-3"]).toMatchObject({ status: "pending_verification", amountMinor: 500 * K, receipt: { mimeType: "image/png" } });
    expect((await statusOf("Musa Danjuma"))["SEED-CANCEL-1"].status).toBe("refunded");

    const unmatched = (await owner.get("/api/v1/payments?list=unmatched")).body.data.payments as Record<string, any>[];
    expect(unmatched.filter((payment) => payment.reference?.startsWith("SEED-")).map((payment) => payment.reference)).toEqual(["SEED-UNMATCHED-1"]);
    const queue = (await owner.get("/api/v1/payments?list=verification")).body.data.payments as Record<string, any>[];
    expect(queue.filter((payment) => payment.reference?.startsWith("SEED-")).map((payment) => payment.reference)).toEqual(["SEED-LATE-3"]);
  });

  it("puts the overdue sale on the collections list, not covered by its smaller pending payment", async () => {
    const owner = await signedInOwner();
    const { overdue } = (await owner.get("/api/v1/collections")).body.data as { overdue: { items: Record<string, any>[] } };
    const late = overdue.items.find((item) => item.buyer.name === "Sola Martins");
    expect(late).toMatchObject({ unit: { label: "A-11" }, pendingMinor: 500 * K, rep: { name: "Ngozi Eze" } });
    expect(overdue.items.map((item) => item.buyer.name)).not.toContain("Bola Adebayo");
  });
});
