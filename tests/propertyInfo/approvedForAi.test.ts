import { Types } from "mongoose";
import { beforeAll, describe, expect, it } from "vitest";
import TestAgent from "supertest/lib/agent";
import { signUpVerified } from "../helpers/api";
import { requestContext } from "../../src/utils/requestContext";
import { propertyInfoService } from "../../src/propertyInfo/service";
import { PropertyInfoVersion } from "../../src/propertyInfo/entity";
import { PropertyInfoStatus } from "../../src/propertyInfo/enum";
import { Estate } from "../../src/estate/entity";

// Spec §13, Phase 2 acceptance: unapproved information is never returned
// to AI functions. propertyInfoService.getApprovedForAi is the only read
// they get; it returns the latest approved version of an active estate in
// the current organisation, and nothing else.

const content = (answer: string) => ({
  prices: [],
  paymentPlans: [],
  titleDocuments: [],
  infrastructure: [],
  inspection: { days: [], videoAvailable: false },
  approvedOffers: [],
  faqs: [{ question: "Which version?", answer }],
});

let owner: TestAgent;
let orgA: Types.ObjectId;
let orgB: Types.ObjectId;

const asA = <T>(fn: () => Promise<T>) => requestContext.runInOrganization(orgA, fn);
const asB = <T>(fn: () => Promise<T>) => requestContext.runInOrganization(orgB, fn);
const forAi = (estateId: string) => asA(() => propertyInfoService.getApprovedForAi(estateId));

const newEstate = async (name: string) => (await owner.post("/api/v1/estates").send({ name })).body.data.estate.id as string;
const draft = async (estateId: string, answer: string) => {
  const id = (await owner.post("/api/v1/property-info").send({ estateId })).body.data.version.id as string;
  expect((await owner.patch(`/api/v1/property-info/${id}`).send({ content: content(answer) })).status).toBe(200);
  return id;
};
const approve = async (id: string) => expect((await owner.patch(`/api/v1/property-info/${id}/approve`)).status).toBe(200);
const discard = async (id: string) => expect((await owner.patch(`/api/v1/property-info/${id}/discard`)).status).toBe(200);
const answerOf = (result: Awaited<ReturnType<typeof forAi>>) => result?.content.faqs[0]?.answer;

beforeAll(async () => {
  const a = await signUpVerified({ organizationName: "AI Org A" });
  owner = a.agent;
  orgA = new Types.ObjectId(a.organization.id as string);
  orgB = new Types.ObjectId((await signUpVerified({ organizationName: "AI Org B" })).organization.id as string);
});

describe("propertyInfoService.getApprovedForAi", () => {
  it("returns nothing while an estate has only a draft", async () => {
    const estateId = await newEstate("Draft Only");
    await draft(estateId, "draft text");
    expect(await forAi(estateId)).toBeNull();
  });

  it("returns the approved version, not a newer draft", async () => {
    const estateId = await newEstate("Approved Then Draft");
    await approve(await draft(estateId, "approved v1"));
    await draft(estateId, "unapproved v2");

    const result = await forAi(estateId);
    expect(result).toMatchObject({ version: 1, estate: { id: estateId, name: "Approved Then Draft" } });
    expect(answerOf(result)).toBe("approved v1");
    expect(result!.contentHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("returns the latest of several approved versions", async () => {
    const estateId = await newEstate("Two Approved");
    await approve(await draft(estateId, "v1"));
    await approve(await draft(estateId, "v2"));
    const result = await forAi(estateId);
    expect(result?.version).toBe(2);
    expect(answerOf(result)).toBe("v2");
  });

  it("never returns a discarded draft", async () => {
    const onlyDiscarded = await newEstate("Only Discarded");
    await discard(await draft(onlyDiscarded, "discarded"));
    expect(await forAi(onlyDiscarded)).toBeNull();

    const approvedThenDiscarded = await newEstate("Approved Then Discarded");
    await approve(await draft(approvedThenDiscarded, "kept v1"));
    await discard(await draft(approvedThenDiscarded, "discarded v2"));
    expect(answerOf(await forAi(approvedThenDiscarded))).toBe("kept v1");
  });

  it("returns nothing for an archived estate, and the approved version again once restored", async () => {
    const estateId = await newEstate("Archived For AI");
    await approve(await draft(estateId, "approved"));
    await owner.patch(`/api/v1/estates/${estateId}/archive`);
    expect(await forAi(estateId)).toBeNull();
    await owner.patch(`/api/v1/estates/${estateId}/restore`);
    expect(answerOf(await forAi(estateId))).toBe("approved");
  });

  it("returns nothing for a deleted estate", async () => {
    const estateId = await newEstate("Deleted For AI");
    await approve(await draft(estateId, "approved"));
    await asA(async () => {
      const estate = await Estate.findById(estateId);
      await estate!.softDelete(new Types.ObjectId());
    });
    expect(await forAi(estateId)).toBeNull();
  });

  it("never returns another organisation's information", async () => {
    const estateId = await newEstate("Org A Approved");
    await approve(await draft(estateId, "org A only"));
    expect(await asB(() => propertyInfoService.getApprovedForAi(estateId))).toBeNull();
    expect(answerOf(await forAi(estateId))).toBe("org A only");
  });

  it("returns nothing for an id that isn't one", async () => {
    expect(await forAi("not-an-id")).toBeNull();
    expect(await forAi(String(new Types.ObjectId()))).toBeNull();
  });

  it("refuses to run outside an organisation", async () => {
    const estateId = await newEstate("No Context");
    await expect(propertyInfoService.getApprovedForAi(estateId)).rejects.toThrow();
  });
});

describe("an approved version can't be changed or deleted, even by code", () => {
  it("save, query updates and deletes leave it as it was", async () => {
    const estateId = await newEstate("Model Immutable");
    const id = await draft(estateId, "approved");
    await approve(id);

    await asA(async () => {
      const doc = await PropertyInfoVersion.findById(id);
      doc!.set("content.faqs", []);
      await expect(doc!.save()).rejects.toThrow(/never change/);

      await PropertyInfoVersion.updateOne({ _id: id }, { $set: { "content.faqs": [], status: PropertyInfoStatus.Draft } });
      await PropertyInfoVersion.updateMany({ estateId }, { $set: { "content.locationDescription": "changed" } });
      await PropertyInfoVersion.findOneAndUpdate({ _id: id }, { $set: { contentHash: "0".repeat(64) } });
      await PropertyInfoVersion.replaceOne({ _id: id }, { estateId, version: 1, status: PropertyInfoStatus.Draft, content: {}, contentHash: "0".repeat(64) });
      await expect(PropertyInfoVersion.deleteOne({ _id: id })).rejects.toThrow(/never deleted/);
      await expect(PropertyInfoVersion.deleteMany({ estateId })).rejects.toThrow(/never deleted/);

      const after = await PropertyInfoVersion.findById(id).lean();
      expect(after).toMatchObject({ status: PropertyInfoStatus.Approved, content: { faqs: [{ answer: "approved" }] } });
      expect(after!.content.locationDescription).toBeUndefined();
    });
  });
});
