import mongoose, { Types } from "mongoose";
import { MARK_UNDONE } from "../../src/buyer/constants";
import { BuyerSource, BuyerStage } from "../../src/buyer/enum";
import { AttributionPlatform } from "../../src/buyerAttribution/enum";
import { CampaignPlatform } from "../../src/campaign/enum";
import { InspectionStatus } from "../../src/inspection/enum";
import { VerificationStatus } from "../../src/paymentState/enum";
import { SystemEventType, TimelineActorType, TimelineKind } from "../../src/timeline/enum";

// What years of real use leave behind, put into the large company straight in
// the (in-memory) database: stages moved back, marks undone, buyers passed
// on, removed, imported or without a history, second payment plans, payments
// nobody has checked. The same every time: who gets what goes by their place.

type Row = Record<string, unknown> & { _id: Types.ObjectId };
const MINUTE = 60_000;
const DAY = 86_400_000;

export const makeUntidy = async (organizationId: Types.ObjectId, reps: Types.ObjectId[]) => {
  const db = mongoose.connection.db!;
  const all = async (name: string, filter = {}) => (await db.collection(name).find({ organizationId, ...filter }).sort({ _id: 1 }).toArray()) as unknown as Row[];
  const write = async (name: string, changes: [Row, Record<string, unknown>][]) => {
    if (changes.length) await db.collection(name).bulkWrite(changes.map(([row, update]) => ({ updateOne: { filter: { _id: row._id }, update } })));
  };
  const every = <T>(rows: T[], step: number, from = 0) => rows.filter((_, index) => index % step === from);
  const after = (when: unknown, ms: number) => new Date((when as Date).getTime() + ms);

  const buyers = await all("buyers");
  const events: Record<string, unknown>[] = [];
  const event = (buyer: Row, eventType: SystemEventType, occurredAt: Date, data: Record<string, unknown>) =>
    events.push({ _id: new Types.ObjectId(), organizationId, buyerId: buyer._id, kind: TimelineKind.SystemEvent, actorType: TimelineActorType.System, eventType, occurredAt, createdAt: occurredAt, data });
  const { StageChanged, Assigned } = SystemEventType;
  const at = (buyer: Row) => buyer.enquiredAt;

  // Qualified in the morning and moved back the same day; some again later.
  for (const buyer of every(buyers, 11)) {
    event(buyer, StageChanged, after(at(buyer), 30 * MINUTE), { from: BuyerStage.Enquiry, to: BuyerStage.Qualified });
    event(buyer, StageChanged, after(at(buyer), 40 * MINUTE), { from: BuyerStage.Qualified, to: BuyerStage.Contacted });
  }
  // Moved back days later, which takes nothing away.
  for (const buyer of every(buyers, 13, 2)) event(buyer, StageChanged, after(at(buyer), 20 * DAY), { from: BuyerStage.Qualified, to: BuyerStage.Enquiry });
  // First qualified long before the enquiry we count them by.
  for (const buyer of every(buyers, 17, 3)) event(buyer, StageChanged, after(at(buyer), -45 * DAY), { from: BuyerStage.Enquiry, to: BuyerStage.Negotiation });
  // At the very same moment as being moved back.
  for (const buyer of every(buyers, 19, 4)) {
    event(buyer, StageChanged, after(at(buyer), 10 * MINUTE), { from: BuyerStage.Enquiry, to: BuyerStage.Qualified });
    event(buyer, StageChanged, after(at(buyer), 10 * MINUTE), { from: BuyerStage.Qualified, to: BuyerStage.Enquiry });
  }
  // A group day's mark, made by mistake and undone.
  for (const buyer of every(buyers, 23, 5)) {
    event(buyer, StageChanged, after(at(buyer), 15 * MINUTE), { from: BuyerStage.Enquiry, to: BuyerStage.InspectionCompleted });
    event(buyer, StageChanged, after(at(buyer), 25 * MINUTE), { from: BuyerStage.InspectionCompleted, to: BuyerStage.Enquiry, via: MARK_UNDONE });
  }
  for (const buyer of every(buyers, 29, 6)) event(buyer, StageChanged, after(at(buyer), 2 * DAY), { from: BuyerStage.Qualified, to: BuyerStage.Lost });
  // Passed on, once or twice, and some to nobody.
  for (const buyer of every(buyers, 7, 1)) {
    const [from, to] = [buyer.assignedUserId as Types.ObjectId | undefined, reps[buyers.indexOf(buyer) % reps.length]];
    event(buyer, Assigned, after(at(buyer), 3 * 60 * MINUTE), { ...(from && { fromUserId: String(from) }), toUserId: String(to) });
  }
  await write("buyers", every(buyers, 14, 1).map((buyer) => [buyer, { $set: { assignedUserId: reps[buyers.indexOf(buyer) % reps.length] } }]));
  for (const buyer of every(buyers, 31, 7)) event(buyer, Assigned, after(at(buyer), 5 * DAY), { ...(buyer.assignedUserId ? { fromUserId: String(buyer.assignedUserId) } : {}) });
  await write("buyers", every(buyers, 31, 7).map((buyer) => [buyer, { $unset: { assignedUserId: 1 } }]));
  // Given to somebody in the moment they were added, or before it, and added
  // twice: the order of their events decides.
  const given = (buyer: Row) => ({ ...(buyer.assignedUserId ? { fromUserId: String(buyer.assignedUserId) } : {}), toUserId: String(reps[buyers.indexOf(buyer) % reps.length]) });
  for (const buyer of every(buyers, 67, 15)) event(buyer, Assigned, after(at(buyer), 0), given(buyer));
  for (const buyer of every(buyers, 71, 16)) event(buyer, Assigned, after(at(buyer), -60 * MINUTE), given(buyer));
  for (const buyer of every(buyers, 73, 17)) event(buyer, SystemEventType.BuyerCreated, after(at(buyer), 60 * MINUTE), { stage: BuyerStage.Contacted, assignedUserId: String(reps[buyers.indexOf(buyer) % reps.length]) });
  await db.collection("timelineevents").insertMany(events);

  // Removed, erased, imported, met at once, and from before histories were kept.
  await write("buyers", every(buyers, 37, 8).map((buyer) => [buyer, { $set: { isDeleted: true, deletedAt: new Date() } }]));
  await write("buyers", every(buyers, 41, 9).map((buyer) => [buyer, { $set: { removedAt: new Date() } }]));
  await write("buyers", every(buyers, 43, 10).map((buyer) => [buyer, { $set: { importBatchId: new Types.ObjectId(), source: BuyerSource.Import } }]));
  await write("buyers", every(buyers, 47, 11).map((buyer) => [buyer, { $set: { source: BuyerSource.WalkIn } }]));
  const created = { eventType: SystemEventType.BuyerCreated };
  await db.collection("timelineevents").updateMany({ organizationId, ...created, buyerId: { $in: every(buyers, 53, 12).map((buyer) => buyer._id) } }, { $set: { "data.stage": BuyerStage.Contacted } });
  await db.collection("timelineevents").updateMany({ organizationId, ...created, buyerId: { $in: every(buyers, 59, 13).map((buyer) => buyer._id) } }, { $set: { "data.stage": BuyerStage.Qualified } });
  await db.collection("timelineevents").deleteMany({ organizationId, kind: TimelineKind.SystemEvent, buyerId: { $in: every(buyers, 61, 14).map((buyer) => buyer._id) } });

  // Visits nobody is named on, and some cancelled.
  const visits = await all("inspections");
  await write("inspections", every(visits, 9).map((visit) => [visit, { $unset: { handledByUserId: 1 } }]));
  await write("inspections", every(visits, 10, 3).map((visit) => [visit, { $set: { status: InspectionStatus.Cancelled } }]));

  // Ads that brought some of them.
  const campaigns = ["Lekki", "Epe", "Ajah"].map((name, index) => ({ _id: new Types.ObjectId(), organizationId, name, refCode: name.toUpperCase(), platform: CampaignPlatform.Facebook, currency: "NGN", isDeleted: index === 2, ...(index !== 1 && { adSpendMinor: 50_000_000 }) }));
  await db.collection("campaigns").insertMany(campaigns);
  await db.collection("buyerattributions").insertMany(
    every(buyers, 5, 2).map((buyer, index) => ({ _id: new Types.ObjectId(), organizationId, buyerId: buyer._id, isFirstTouch: true, touchedAt: at(buyer), platform: index % 4 ? AttributionPlatform.Facebook : AttributionPlatform.Offline, ...(index % 4 && { campaignId: campaigns[index % 3]._id }) }))
  );

  // Cancelled sales; a second plan that keeps the first three instalments.
  const sales = await all("sales");
  await write("sales", every(sales, 15, 4).map((sale) => [sale, { $set: { cancelledAt: after(new Date(`${sale.saleDate as string}T10:00:00.000Z`), 40 * DAY), isActive: false } }]));
  await db.collection("saleaccounts").updateMany({ organizationId, saleId: { $in: every(sales, 15, 4).map((sale) => sale._id) } }, { $set: { isActive: false } });
  const [versions, instalments] = [await all("scheduleversions"), await all("instalments")];
  for (const sale of every(sales, 12, 5)) {
    const first = versions.find((version) => String(version.saleId) === String(sale._id))!;
    const rows = instalments.filter((row) => String(row.saleId) === String(sale._id)).sort((a, b) => (a.sequence as number) - (b.sequence as number));
    const versionId = new Types.ObjectId();
    const added = rows.slice(3).map((row, index) => ({ ...row, _id: new Types.ObjectId(), scheduleVersionId: versionId, sequence: rows.length + index, amountDueMinor: (row.amountDueMinor as number) + 1_000 }));
    await db.collection("instalments").insertMany(added as never[]);
    await db.collection("scheduleversions").insertOne({ ...first, _id: versionId, version: 2, effectiveAt: after(first.effectiveAt, 70 * DAY), instalmentIds: [...rows.slice(0, 3), ...added].map((row) => row._id) } as never);
  }

  // Not checked yet, refused, and with nobody's name on it.
  const states = await all("paymentstates");
  await write("paymentstates", every(states, 20, 6).map((state) => [state, { $set: { verificationStatus: VerificationStatus.PendingVerification } }]));
  await write("paymentstates", every(states, 33, 7).map((state) => [state, { $set: { verificationStatus: VerificationStatus.Rejected } }]));
  await write("paymentstates", every(states, 45, 8).map((state) => [state, { $unset: { currentBuyerId: 1, currentSaleId: 1 }, $set: { isMatched: false } }]));
  await write("paymentstates", every(states, 21, 9).map((state) => [state, { $set: { reversedMinor: state.amountMinor } }]));
};
