import { Types } from "mongoose";
import { BuyerSource } from "../../src/buyer/enum";
import { InspectionStatus } from "../../src/inspection/enum";
import { AddResult, DayMark, EarlierVisit } from "../../src/inspectionDay/enum";
import { inspectionDayMarkService } from "../../src/inspectionDay/marks";
import { inspectionDayService } from "../../src/inspectionDay/service";
import { IUser } from "../../src/user/interface";
import { at } from "../helpers/ledger";
import { World } from "../metrics/dataset";
import { companyOf, ownerOf, repUser } from "../metrics/helpers";
import { DAY, PRICES, Rep, Step, STEPS } from "./expected";

// Builds the group day of docs/architecture/17 §C4.5 through the app's own
// services, each step at its own minute, and keeps the seats after each.
const lagos = (when: string) => new Date(`${when.replace(" ", "T")}:00.000+01:00`);

export const buildGroupDay = async () => {
  const world = await World.create("QA Group Day Homes", "2026-08-01 08:00");
  const reps = { [Rep.Ada]: await world.person("Ada"), [Rep.Bayo]: await world.person("Bayo") };
  const company = await companyOf(world.organizationId);
  const owner = ownerOf(world) as unknown as IUser;
  const userFor = (rep: Rep) => repUser(reps[rep]) as unknown as IUser;

  // Everybody but Peju, who turns up on the day, was known before.
  const buyers = new Map<string, Types.ObjectId>();
  for (const { buyer, by } of STEPS) {
    if (!buyers.has(buyer) && buyer !== "peju") buyers.set(buyer, await world.buyer({ name: buyer, source: BuyerSource.Referral, rep: reps[by], on: "2026-08-02 09:00" }));
  }
  at(lagos("2026-08-02 12:00").toISOString());
  const day = await world.inOrg(() =>
    inspectionDayService.make(owner, company as never, { estateId: String(world.estateId), startsAt: lagos(DAY.startsAt), meetingPoint: "Main gate", inChargeUserId: String(reps[Rep.Ada]), seats: DAY.seats })
  );

  const visits = new Map<string, Types.ObjectId>();
  const sales = new Map<string, Types.ObjectId>();
  const seats: { step: string; taken: number }[] = [];
  for (const { on, step, buyer, by, guests = 0, visitAt, taken } of STEPS) {
    const user = userFor(by);
    const id = buyers.get(buyer)!;
    const now = <T>(fn: () => PromiseLike<T>) => {
      at(lagos(on).toISOString());
      return world.inOrg(fn);
    };
    const add = async (result: AddResult, earlierVisit?: EarlierVisit) => {
      const { answers } = await now(() => inspectionDayService.add(user, day.id, { buyers: [{ buyerId: String(id), guests, earlierVisit }] }));
      if (answers[0].result !== result) throw new Error(`${on} ${buyer}: ${answers[0].result}, not ${result}`);
    };
    const mark = (which: DayMark) => now(() => inspectionDayMarkService.mark(user, day.id, { buyerId: String(id), mark: which, seen: InspectionStatus.Scheduled, tappedAgoMs: 0 }));
    const steps: Record<Step, () => Promise<unknown>> = {
      [Step.Visit]: async () => visits.set(buyer, await world.book(id, reps[by], on, visitAt!)),
      [Step.VisitDone]: () => world.visit(visits.get(buyer)!, InspectionStatus.Completed, on),
      [Step.Add]: () => add(AddResult.Added),
      [Step.MoveRefused]: () => add(AddResult.NoSeat, EarlierVisit.Move),
      [Step.Move]: () => add(AddResult.Moved, EarlierVisit.Move),
      [Step.TakeOff]: () => now(() => inspectionDayService.takeOff(user, day.id, String(id))),
      [Step.Came]: () => mark(DayMark.Came),
      [Step.DidNotCome]: () => mark(DayMark.DidNotCome),
      [Step.Arrive]: async () => {
        const arrived = await now(() => inspectionDayMarkService.arrive(user, company as never, day.id, { guests, phone: "08031230099", name: "Peju", source: BuyerSource.WalkIn }));
        buyers.set(buyer, new Types.ObjectId(arrived.buyer.id));
      },
      [Step.Buy]: async () => {
        const [saleDate] = on.split(" ");
        sales.set(buyer, await world.sale({ buyer: id, on, saleDate, price: PRICES[buyer as keyof typeof PRICES], deposit: 1_000_000, instalments: 1, firstDue: "2026-09-20" }));
      },
      [Step.CancelSale]: () => world.cancel(sales.get(buyer)!, on),
    };
    await steps[step]();
    if (taken !== undefined) seats.push({ step: `${on} ${step} ${buyer}`, taken: (await world.inOrg(() => inspectionDayService.load(day.id))).seatsTaken });
  }
  return { world, company, owner, userFor, reps, buyers, dayId: day.id, seats };
};
export type GroupDay = Awaited<ReturnType<typeof buildGroupDay>>;
