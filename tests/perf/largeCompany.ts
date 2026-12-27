import crypto from "crypto";
import mongoose, { Types } from "mongoose";
import { realTime } from "../helpers/ledger";
import { BuyerSource, BuyerStage } from "../../src/buyer/enum";
import { InspectionStatus } from "../../src/inspection/enum";
import { AiSuggestionKind, AiSuggestionStatus } from "../../src/aiSuggestion/enum";
import { MessagePurpose } from "../../src/timeline/enum";
import { zonedTime } from "../../src/utils/zonedTime";
import { World } from "../metrics/dataset";
import { AuditAction, AuditEntity, AuditScope } from "../../src/auditEvent/enum";
import { Role } from "../../src/user/enum";
import { ActorType } from "../../src/utils/enum";

// 16 §12.3: a company with 5,000 buyers, 1,000 sales and 12 months behind it.
// A few real stories a month go through the app's own services; their records
// are then copied with new ids and moved by up to 27 days, so every sale has
// the schedule, ledger and payments a real one has. In-memory database only.

const MONTHS = 12;
const SHIFT = 28;
const SOURCES = [BuyerSource.Facebook, BuyerSource.Instagram, BuyerSource.TikTok, BuyerSource.WhatsApp, BuyerSource.Referral, BuyerSource.WalkIn];

type Doc = Record<string, unknown> & { _id: Types.ObjectId };
type Story = Map<string, Doc[]>;

export const buildLargeCompany = async ({ buyers, sales, reps: repCount }: { buyers: number; sales: number; reps: number }) => {
  const today = zonedTime.calendarDate(new Date(), "Africa/Lagos");
  const start = zonedTime.addCalendarDays(today, -(MONTHS * 30));
  const world = await World.create("Speed Homes", `${start} 08:00`);
  const reps: Types.ObjectId[] = [];
  for (let index = 0; index < repCount; index++) reps.push(await world.person(`Rep${index}`));
  const db = mongoose.connection.db!;
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name).filter((name) => !name.startsWith("system."));
  const idsIn = async () => new Map(await Promise.all(names.map(async (name) => [name, new Set((await db.collection(name).find({}, { projection: { _id: 1 } }).toArray()).map((doc) => String(doc._id)))] as const)));

  // What one story wrote, in every collection.
  const record = async (tell: () => Promise<void>): Promise<Story> => {
    const before = await idsIn();
    await tell();
    const story: Story = new Map();
    for (const name of names) {
      const added = (await db.collection(name).find().toArray()).filter((doc) => !before.get(name)!.has(String(doc._id)));
      if (added.length) story.set(name, added as unknown as Doc[]);
    }
    return story;
  };

  // Dates a story may still reach, moved by up to SHIFT days, and stay in the past.
  const last = zonedTime.addCalendarDays(today, -SHIFT);
  const on = (from: string, days: number) => zonedTime.addCalendarDays(from, days);
  const M = 1_000_000;

  const saleStory = (from: string, rep: Types.ObjectId, source: BuyerSource) => async () => {
    const then = async (days: number, act: (date: string) => Promise<unknown>) => (on(from, days) <= last ? act(on(from, days)) : undefined);
    const buyer = await world.buyer({ name: "Speed Buyer", source, rep, on: `${from} 09:00` });
    await world.call(buyer, rep, `${from} 11:00`);
    await world.stage(buyer, BuyerStage.Qualified, `${from} 12:00`);
    for (const minute of [10, 20, 30, 40, 50]) await world.message(buyer, rep, `${from} 12:${minute}`, MessagePurpose.FollowUp);
    const visit = await world.book(buyer, rep, `${from} 13:00`, `${from} 15:00`);
    await world.visit(visit, InspectionStatus.Completed, `${from} 16:00`);
    const sale = await world.sale({ buyer, on: `${from} 17:00`, saleDate: from, price: 10 * M, deposit: 4 * M, instalments: 12, firstDue: on(from, 30) });
    const deposit = await world.pay(buyer, sale, `${from} 17:30`, from, 4 * M);
    for (let month = 1; month <= 8; month++) await then(month * 30, (date) => world.pay(buyer, sale, `${date} 10:00`, date, 500_000));
    await then(20, () => world.reverse(deposit, 100_000, `${on(from, 20)} 10:00`));
    for (const days of [95, 185, 275]) await then(days, (date) => world.message(buyer, rep, `${date} 10:00`, MessagePurpose.InstalmentOverdue, sale));
  };
  const leadStory = (from: string, rep: Types.ObjectId, source: BuyerSource) => async () => {
    const buyer = await world.buyer({ name: "Speed Lead", source, rep, on: `${from} 09:00` });
    await world.message(buyer, rep, `${from} 12:00`);
    for (const minute of [10, 20, 30, 40, 50]) await world.message(buyer, rep, `${from} 12:${minute}`, MessagePurpose.FollowUp);
    await world.call(buyer, rep, `${from} 14:00`);
    await world.stage(buyer, BuyerStage.Qualified, `${from} 15:00`);
    const visit = await world.book(buyer, rep, `${from} 16:00`, `${from} 17:00`);
    await world.visit(visit, InspectionStatus.NoShow, `${from} 18:00`);
    await world.nextAction(buyer, `${from} 19:00`, `${on(from, 3)} 09:00`);
  };
  const quietStory = (from: string, rep: Types.ObjectId, source: BuyerSource) => async () => {
    const buyer = await world.buyer({ name: "Speed Quiet", source, on: `${from} 09:00` });
    await world.assign(buyer, rep, `${from} 10:00`);
  };

  const repIds = new Set(reps.map(String));
  let serial = 0;
  // A copy: new ids everywhere they are used, another rep, days later.
  const copy = (story: Story, rep: Types.ObjectId, days: number) => {
    const ids = new Map<string, Types.ObjectId>();
    for (const docs of story.values()) for (const doc of docs) ids.set(String(doc._id), new Types.ObjectId());
    const number = ++serial;
    const swap = (value: unknown, field: string): unknown => {
      if (value instanceof Types.ObjectId || (value as { _bsontype?: string })?._bsontype === "ObjectId") return repIds.has(String(value)) ? rep : (ids.get(String(value)) ?? value);
      if (value instanceof Date) return new Date(value.getTime() + days * 86_400_000);
      if (Array.isArray(value)) return value.map((entry) => swap(entry, field));
      if (value && typeof value === "object") return (value as { _bsontype?: string })._bsontype ? value : Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, swap(inner, key)]));
      if (typeof value !== "string") return value;
      if (field === "phoneE164") return `+23490${String(10_000_000 + number)}`;
      if (field === "label") return `Copy ${number}`;
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return zonedTime.addCalendarDays(value, days);
      if (/^[a-f0-9]{24}$/.test(value)) return repIds.has(value) ? String(rep) : String(ids.get(value) ?? value);
      return /^[a-f0-9]{8}-[a-f0-9]{4}-/.test(value) ? crypto.randomUUID() : value;
    };
    return new Map([...story].map(([name, docs]) => [name, docs.map((doc) => swap(doc, "") as Doc)]));
  };
  const multiply = async (story: Story, copies: number) => {
    const all = new Map<string, Doc[]>();
    for (let index = 0; index < copies; index++) for (const [name, docs] of copy(story, reps[index % reps.length], index % SHIFT)) all.set(name, [...(all.get(name) ?? []), ...docs]);
    for (const [name, docs] of all) await db.collection(name).insertMany(docs as never[], { ordered: false });
  };

  const [salesEach, leadsEach] = [Math.ceil(sales / MONTHS), Math.ceil((buyers - sales) / MONTHS / 2)];
  for (let month = 0; month < MONTHS; month++) {
    const from = zonedTime.addCalendarDays(start, month * 30 + 2);
    const [rep, source] = [reps[month % reps.length], SOURCES[month % SOURCES.length]];
    await multiply(await record(saleStory(from, rep, source)), salesEach - 1);
    const [accepted, open] = [AiSuggestionStatus.Accepted, AiSuggestionStatus.Pending];
    await multiply(await record(async () => { await world.suggestion(AiSuggestionKind.ReceiptMatch, accepted, `${from} 10:00`, `${on(from, 14)} 10:00`, rep); await world.suggestion(AiSuggestionKind.DraftMessage, open, `${from} 11:00`, `${on(from, 14)} 11:00`); }), 100);
    await multiply(await record(leadStory(from, rep, source)), leadsEach - 1);
    await multiply(await record(quietStory(from, rep, source)), leadsEach - 1);
  }
  realTime();
  // Every sign-in is in the activity log beside the role changes that say
  // whose an enquiry was (16 §7.3): two a day each, for the whole time, and
  // ten people who were an Owner/Admin for their first month.
  const event = (entityId: Types.ObjectId, action: AuditAction, days: number, more = {}) => ({ _id: new Types.ObjectId(), scope: AuditScope.Organization, organizationId: world.organizationId, actorType: ActorType.User, actorId: entityId, entity: AuditEntity.User, entityId, action, createdAt: new Date(`${on(start, days)}T08:00:00.000Z`), ...more });
  const signIns = reps.flatMap((rep) => Array.from({ length: MONTHS * 60 }, (_, index) => event(rep, AuditAction.UserLoggedIn, index >> 1)));
  const changes = reps.slice(0, 10).map((rep) => event(rep, AuditAction.UserRoleChanged, 30, { details: { from: Role.OwnerAdmin, to: Role.SalesRep } }));
  await db.collection("auditevents").insertMany([...signIns, ...changes]);
  return { world, reps, today };
};
