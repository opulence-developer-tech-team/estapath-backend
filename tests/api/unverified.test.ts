import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { User } from "../../src/user/entity";
import { Organization } from "../../src/organization/entity";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditAction, AuditScope } from "../../src/auditEvent/enum";
import { UnscopedReason } from "../../src/utils/enum";
import { UnverifiedRemovalReason } from "../../src/unverifiedAccount/enum";
import { unverifiedAccountService } from "../../src/unverifiedAccount/service";
import { asOrganization, asPlatform } from "../helpers/context";
import { newAgent, signUp, signUpVerified, uniqueEmail } from "../helpers/api";

// P1-QA2 answer 7: unverified sign-ups give way to a new one, and
// are removed after 7 days; their audit events are kept.

const HOUR = 60 * 60 * 1000;

const userByEmail = (email: string) => User.findOne({ email }).setOptions({ unscoped: UnscopedReason.EmailUniquenessCheck }).lean();

// Makes an account look older than it is.
const age = async (email: string, hours: number) => {
  const user = await userByEmail(email);
  await asOrganization(user!.organizationId, () =>
    User.updateOne({ _id: user!._id }, { $set: { createdAt: new Date(Date.now() - hours * HOUR) } }, { timestamps: false, overwriteImmutable: true })
  );
  return user!;
};

const signUpUnverified = async (organizationName = "Left Unverified Ltd") => {
  const email = uniqueEmail("unverified");
  expect((await signUp(newAgent(), { email, organizationName })).status).toBe(201);
  return email;
};

const removalEvents = (userId: Types.ObjectId) =>
  asPlatform(() => AuditEvent.find({ scope: AuditScope.Platform, action: AuditAction.UnverifiedAccountRemoved, entityId: userId }).lean());

describe("taking over an unverified sign-up", () => {
  // 19 §D9 (1 January 2027): at once, not after 24 hours.
  it("happens at once: the newest sign-up counts", async () => {
    const email = await signUpUnverified();
    const old = await userByEmail(email);
    expect((await signUp(newAgent(), { email })).status).toBe(201);
    expect(String((await userByEmail(email))!._id)).not.toBe(String(old!._id));
    expect(await Organization.findById(old!.organizationId)).toBeNull();
  });

  it("a day later too, a new sign-up replaces the account and its empty organisation; audit events are kept", async () => {
    const email = await signUpUnverified("Old Name Homes");
    const old = await age(email, 25);

    const res = await signUp(newAgent(), { email, organizationName: "New Name Homes" });
    expect(res.status).toBe(201);

    const now = await userByEmail(email);
    expect(String(now!._id)).not.toBe(String(old._id));
    expect(String(now!.organizationId)).not.toBe(String(old.organizationId));
    expect(await Organization.findById(old.organizationId)).toBeNull();
    expect((await Organization.findById(now!.organizationId))!.name).toBe("New Name Homes");

    const kept = await asOrganization(old.organizationId, () => AuditEvent.find().lean());
    expect(kept.map((event) => event.action)).toEqual(expect.arrayContaining([AuditAction.UserSignedUp, AuditAction.OrganizationCreated]));

    const [removed] = await removalEvents(old._id);
    expect(removed.details).toMatchObject({
      reason: UnverifiedRemovalReason.TakenOver,
      organizationId: String(old.organizationId),
      organizationName: "Old Name Homes",
      organizationRemoved: true,
    });
  });

  it("never applies to a verified account, however old", async () => {
    const { email } = await signUpVerified();
    const before = await age(email, 24 * 30);
    await signUp(newAgent(), { email });
    const after = await userByEmail(email);
    expect(String(after!._id)).toBe(String(before._id));
    expect(after!.organizationId).toEqual(before.organizationId);
  });
});

describe("daily clean-up of unverified sign-ups", () => {
  it("removes ones older than 7 days with their empty organisations, and nothing else", async () => {
    const expired = await age(await signUpUnverified(), 24 * 7 + 1);
    const recent = await age(await signUpUnverified(), 24 * 6);
    const verified = await signUpVerified();
    await age(verified.email, 24 * 30);

    const result = await unverifiedAccountService.sweep();
    expect(result.failed).toBe(0);
    expect(result.removed).toBeGreaterThanOrEqual(1);

    expect(await User.exists({ _id: expired._id }).setOptions({ unscoped: UnscopedReason.SchedulerSweep })).toBeNull();
    expect(await Organization.findById(expired.organizationId)).toBeNull();
    expect(await User.exists({ _id: recent._id }).setOptions({ unscoped: UnscopedReason.SchedulerSweep })).not.toBeNull();
    expect(await userByEmail(verified.email)).not.toBeNull();

    const [removed] = await removalEvents(expired._id);
    expect(removed.details).toMatchObject({ reason: UnverifiedRemovalReason.Expired, organizationRemoved: true });
    const kept = await asOrganization(expired.organizationId, () => AuditEvent.find().lean());
    expect(kept.length).toBeGreaterThan(0);

    // A second run leaves these alone.
    expect((await unverifiedAccountService.sweep()).failed).toBe(0);
    expect(await removalEvents(expired._id)).toHaveLength(1);
    expect(await User.exists({ _id: recent._id }).setOptions({ unscoped: UnscopedReason.SchedulerSweep })).not.toBeNull();
  });
});
