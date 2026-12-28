import { afterAll, beforeAll, expect, it } from "vitest";
import { Types } from "mongoose";
import { BuyerSource } from "../../src/buyer/enum";
import { MetricKey } from "../../src/metrics/enum";
import { metricsService } from "../../src/metrics/service";
import { MessageDirection, MessagePurpose } from "../../src/timeline/enum";
import { realTime } from "../helpers/ledger";
import { World } from "./dataset";
import { companyOf, ownerOf } from "./helpers";

// 28 December 2026: first contact is OURS. A message the buyer sent is not us
// reaching them; from Phase 9 such messages are on the timeline too.
// Worked by hand (doc 16 §5):
//
// | Buyer   | Enquired     | Wrote to us | We wrote    | Waited            |
// | Replied | 2 Jun 09:00  | 09:05       | 12:00       | 3 h = 180 min     |
// | Ignored | 3 Jun 09:00  | 09:05       | never       | not yet contacted |
// | First   | 4 Jun 09:00  | 11:00       | 10:00       | 1 h = 60 min      |
//
// Average (180 + 60) / 2 = 120 min. Not yet contacted: 1.
const JUNE = { from: "2026-06-01", to: "2026-06-30" };
const now = new Date("2026-07-20T11:00:00.000Z");

let w: World;
let company: Awaited<ReturnType<typeof companyOf>>;

beforeAll(async () => {
  w = await World.create("QA First Contact Homes", "2026-05-28 09:00");
  const ada = await w.person("Ada");
  const buyer = (name: string, on: string) => w.buyer({ name, source: BuyerSource.Facebook, rep: ada, on });
  const theirs = (id: Types.ObjectId, on: string) => w.message(id, ada, on, MessagePurpose.FollowUp, undefined, MessageDirection.Inbound);

  const replied = await buyer("Replied", "2026-06-02 09:00");
  await theirs(replied, "2026-06-02 09:05");
  await w.message(replied, ada, "2026-06-02 12:00");
  await theirs(await buyer("Ignored", "2026-06-03 09:00"), "2026-06-03 09:05");
  const first = await buyer("First", "2026-06-04 09:00");
  await w.message(first, ada, "2026-06-04 10:00");
  await theirs(first, "2026-06-04 11:00");
  realTime();
  company = await companyOf(w.organizationId);
}, 60_000);

afterAll(realTime);

const sales = () => w.inOrg(() => metricsService.sales(ownerOf(w), company, JUNE, now));
const names = async (metric: MetricKey) => (await w.inOrg(() => metricsService.rows(ownerOf(w), company, { ...JUNE, metric, page: 1 }, now))).rows.map((row) => row.buyer?.name).sort();

it("only our own message stops the clock, never the buyer's", async () => {
  const { firstContact, figures } = await sales();
  expect(firstContact.average.value).toBe(120);
  expect(firstContact.timed).toBe(2);
  expect(figures[MetricKey.NotYetContacted]?.value).toBe(1);
});

it("a buyer who wrote to us and got no answer is on the not yet contacted list", async () => {
  expect(await names(MetricKey.NotYetContacted)).toEqual(["Ignored"]);
  expect(await names(MetricKey.FirstContact)).toEqual(["First", "Replied"]);
});
