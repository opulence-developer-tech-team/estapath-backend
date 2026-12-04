import { Types } from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";
import { clearDatabase } from "../helpers/db";
import { asOrganization, asPlatform } from "../helpers/context";
import { AuditEvent } from "../../src/auditEvent/entity";
import { auditEventService } from "../../src/auditEvent/service";
import { AuditAction, AuditEntity, AuditScope } from "../../src/auditEvent/enum";
import { AppendOnlyViolationError, TenantViolationError } from "../../src/utils/error";
import { ActorType } from "../../src/utils/enum";

// Correction 4: AuditEvent is platform-level with its own scope rule.
const orgA = new Types.ObjectId();
const orgB = new Types.ObjectId();

const record = (action: AuditAction) =>
  auditEventService.record({ action, entity: AuditEntity.Organization, entityId: new Types.ObjectId() });

describe("auditScopePlugin", () => {
  beforeEach(async () => {
    await clearDatabase();
    await asOrganization(orgA, () => record(AuditAction.OrganizationUpdated));
    await asOrganization(orgB, () => record(AuditAction.OrganizationUpdated));
    await asPlatform(() => record(AuditAction.OrganizationCreated));
  });

  it("records organisation events with the context's organisation, platform events without one", async () => {
    const [orgEvent] = await asOrganization(orgA, () => AuditEvent.find().lean());
    expect(orgEvent).toMatchObject({ scope: AuditScope.Organization, organizationId: orgA });
    const [platformEvent] = await asPlatform(() => AuditEvent.find({ scope: AuditScope.Platform }).lean());
    expect(platformEvent.organizationId).toBeUndefined();
  });

  it("organisation requests read only their own organisation's events", async () => {
    const { events } = await asOrganization(orgA, () => auditEventService.listForOrganization({ limit: 50 }));
    expect(events).toHaveLength(1);
    expect(events[0].organizationId).toEqual(orgA);
  });

  it("organisation requests cannot name another organisation or read platform events", async () => {
    await expect(asOrganization(orgA, () => AuditEvent.find({ organizationId: orgB }))).rejects.toBeInstanceOf(TenantViolationError);
    await expect(asOrganization(orgA, () => AuditEvent.find({ scope: AuditScope.Platform }))).rejects.toBeInstanceOf(TenantViolationError);
  });

  it("platform requests read platform events only", async () => {
    const { events } = await asPlatform(() => auditEventService.listPlatformEvents({ limit: 50 }));
    expect(events.map((e) => e.scope)).toEqual([AuditScope.Platform]);
    await expect(asPlatform(() => AuditEvent.find())).rejects.toBeInstanceOf(TenantViolationError);
  });

  it("reads with no context, and aggregates, are refused", async () => {
    await expect(AuditEvent.find().exec()).rejects.toBeInstanceOf(TenantViolationError);
    await expect(asOrganization(orgA, () => AuditEvent.aggregate([{ $count: "n" }]))).rejects.toBeInstanceOf(TenantViolationError);
  });

  it("is append-only", async () => {
    await expect(asOrganization(orgA, () => AuditEvent.deleteMany({}))).rejects.toBeInstanceOf(AppendOnlyViolationError);
  });

  it("an organisation event must carry an organisation and a platform event must not", async () => {
    await expect(AuditEvent.create({ scope: AuditScope.Organization, actorType: ActorType.System, entity: AuditEntity.User, entityId: new Types.ObjectId(), action: AuditAction.UserLoggedIn })).rejects.toThrow();
    await expect(AuditEvent.create({ scope: AuditScope.Platform, organizationId: orgA, actorType: ActorType.System, entity: AuditEntity.User, entityId: new Types.ObjectId(), action: AuditAction.UserLoggedIn })).rejects.toThrow();
  });
});
