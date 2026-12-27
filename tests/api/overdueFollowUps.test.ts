import { beforeAll, describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { Buyer } from "../../src/buyer/entity";
import { dashboardService } from "../../src/dashboard/service";
import { DailyReason } from "../../src/dailyList/enum";
import { dailyListService } from "../../src/dailyList/service";
import { Organization } from "../../src/organization/entity";
import { IOrganization } from "../../src/organization/interface";
import { User } from "../../src/user/entity";
import { IUser } from "../../src/user/interface";

// Phase 7 Stage 1 (1D.2): one meaning of an overdue follow-up. Its calendar
// day, in the organisation's time zone, is before today: the dashboard and
// Today agree at any moment. The buyers list's own test is in the web app.
let organization: IOrganization;
let user: IUser;
const inOrg = <T>(fn: () => PromiseLike<T>) => requestContext.runInOrganization(organization._id, async () => await fn());

beforeAll(async () => {
  const account = await signUpVerified();
  organization = (await requestContext.runAsPlatform(() => Organization.findById(account.organization.id)))!;
  user = (await inOrg(() => User.findById(account.user.id)))!;
  const res = await account.agent.post("/api/v1/buyers").send({ name: "Chidi Okafor", phone: "08074440001", source: "referral", assignedUserId: account.user.id });
  expect(res.status).toBe(201);
  // Contacted long ago, so that nothing but the follow-up puts them on Today.
  await inOrg(() =>
    Buyer.updateOne({ _id: new Types.ObjectId(res.body.data.buyer.id as string) }, { nextAction: "Call back", nextActionAt: new Date("2027-01-12T09:00:00+01:00"), stage: "contacted", enquiredAt: new Date("2026-11-01T09:00:00+01:00") })
  );
});

const at = async (moment: string) => {
  const now = new Date(moment);
  const dashboard = await inOrg(() => dashboardService.summary(user, organization.timezone, organization.currency, now));
  const today = await inOrg(() => dailyListService.list(user, organization, {}, now));
  return { dashboard: dashboard.attention.overdueNextActions.count, listed: dashboard.attention.overdueNextActions.items.length, today: today.counts[DailyReason.FollowUpOverdue] ?? 0 };
};
const none = { dashboard: 0, listed: 0, today: 0 };
const one = { dashboard: 1, listed: 1, today: 1 };

describe("an overdue follow-up is the same one on the dashboard and on Today", () => {
  it.each([
    ["two hours after its time, the same day", "2027-01-12T11:00:00+01:00", none],
    ["one minute before midnight", "2027-01-12T23:59:00+01:00", none],
    ["at midnight, a new day", "2027-01-13T00:00:00+01:00", one],
    ["one minute after midnight", "2027-01-13T00:01:00+01:00", one],
    ["the day before", "2027-01-11T23:59:00+01:00", none],
  ])("%s", async (_, moment, expected) => expect(await at(moment)).toEqual(expected));
});
