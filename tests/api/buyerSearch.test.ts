import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { Types } from "mongoose";
import { signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { Buyer } from "../../src/buyer/entity";
import { BuyerLocationType, BuyerSource, BuyerStage } from "../../src/buyer/enum";
import { buyerService } from "../../src/buyer/service";

// P3-FIX A2: name search is a word-start regex that scans the
// organisation's buyers; a full phone number is an exact match on the
// unique phone index. Times a search over 5,000 buyers in the in-memory
// database (recorded in PROGRESS.md).

const BUYERS = 5_000;
const FIRST = ["Adaeze", "Bola", "Chidi", "Damilola", "Emeka", "Funke", "Gbenga", "Halima", "Ifeanyi", "Jide"];
const LAST = ["Okafor", "Adeyemi", "Bello", "Eze", "Nwosu", "Ogunleye", "Musa", "Abubakar", "Obi", "Lawal"];

let owner: TestAgent;
let orgId: Types.ObjectId;
let ownerId: Types.ObjectId;

// 0803 900 0000 + index, in E.164.
const phoneOf = (index: number) => `+234803${String(9_000_000 + index)}`;

const timed = async (agent: TestAgent, search: string) => {
  const started = performance.now();
  const res = await agent.get("/api/v1/buyers").query({ search, limit: 25 });
  return { res, ms: Math.round(performance.now() - started) };
};

beforeAll(async () => {
  const account = await signUpVerified();
  owner = account.agent;
  orgId = new Types.ObjectId(account.organization.id);
  ownerId = new Types.ObjectId(account.user.id);
  const now = Date.now();
  const stages = Object.values(BuyerStage);
  const docs = Array.from({ length: BUYERS }, (_, index) => {
    const name = `${FIRST[index % 10]} ${LAST[Math.floor(index / 10) % 10]} ${index}`;
    const at = new Date(now - index * 60_000);
    return {
      organizationId: orgId,
      name,
      nameLower: buyerService.nameKey(name),
      phoneE164: phoneOf(index),
      source: BuyerSource.Referral,
      locationType: BuyerLocationType.InCountry,
      countryCode: "NG",
      timezone: "Africa/Lagos",
      currency: "NGN",
      stage: stages[index % 6],
      stageChangedAt: at,
      enquiredAt: at,
      createdBy: ownerId,
      createdAt: at,
      updatedAt: at,
    };
  });
  // Straight into the collection: 5,000 buyers through the API would take minutes.
  await Buyer.collection.insertMany(docs.map((doc) => ({ ...doc, isDeleted: false, optedOut: false, salesAutomation: false, paymentReminders: false, hasSale: false, preferredChannel: "whatsapp", interests: { estateIds: [], unitTypes: [] } })));
}, 120_000);

describe("searching 5,000 buyers", () => {
  it("a full phone number is an exact match on the phone index", async () => {
    const filter = buyerService.searchFilter("0803 900 1234", "NG");
    expect(filter).toEqual({ phoneE164: phoneOf(1234) });
    const plan = await requestContext.runInOrganization(orgId, async () => JSON.stringify(await Buyer.find(filter).explain("queryPlanner")));
    expect(plan).toContain('"indexName":"buyer_phone_unique"');
    expect(plan).not.toContain("COLLSCAN");

    const { res, ms } = await timed(owner, "0803 900 1234");
    expect(res.status).toBe(200);
    expect(res.body.data.buyers.map((buyer: { phoneE164: string }) => buyer.phoneE164)).toEqual([phoneOf(1234)]);
    console.info(`[search timing] full phone over ${BUYERS} buyers: ${ms} ms`);
  });

  it("a word-start name search finds every match and stays fast enough for the pilot", async () => {
    // Warm-up, then the median of five.
    await timed(owner, "okafor");
    const times: number[] = [];
    let total = 0;
    for (let run = 0; run < 5; run++) {
      const { res, ms } = await timed(owner, "okafor");
      expect(res.status).toBe(200);
      total = res.body.data.counts.total;
      times.push(ms);
    }
    // "Okafor" is the surname of one buyer in ten.
    expect(total).toBe(BUYERS / 10);
    // Word start only: "kafor" is inside a word, so nobody.
    expect((await timed(owner, "kafor")).res.body.data.counts.total).toBe(0);
    const median = times.sort((a, b) => a - b)[2];
    console.info(`[search timing] name "okafor" over ${BUYERS} buyers: median ${median} ms (runs ${times.join(", ")} ms)`);
    expect(median).toBeLessThan(1_500);
  });
});
