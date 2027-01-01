import { Types } from "mongoose";
import { aiReadinessService, missingItems } from "../ai/readiness";
import { Buyer } from "../buyer/entity";
import { Campaign } from "../campaign/entity";
import { marketConfig } from "../config/market";
import { Estate } from "../estate/entity";
import { EstateStatus } from "../estate/enum";
import { IEstate } from "../estate/interface";
import { ImportBatch } from "../importBatch/entity";
import { ImportBatchStatus } from "../importBatch/enum";
import { Invitation } from "../invitation/entity";
import { InvitationStatus } from "../invitation/enum";
import { Organization } from "../organization/entity";
import { IOrganization } from "../organization/interface";
import { Payment } from "../payment/entity";
import { PaymentPlan } from "../paymentPlan/entity";
import { Sale } from "../sale/entity";
import { Unit } from "../unit/entity";
import { User } from "../user/entity";
import { UserStatus } from "../user/enum";
import { IUser } from "../user/interface";
import { utils } from "../utils";
import { REQUIRED_STEPS, SETUP_DAYS, SETUP_ESTATES, SETUP_ORDER } from "./constants";
import { SetupStep, SetupStepState } from "./enum";
import { IChangeSetupInput, IFirstPaymentAt, ISetup } from "./interface";

type SetupEstateRow = Pick<IEstate, "_id" | "name" | "status" | "isDeleted" | "ai">;
type SetupOrganization = Pick<IOrganization, "_id" | "country" | "settings" | "setup">;

const FINISHED: ISetup = { finished: true, steps: [], next: null, allSet: true, estate: null, firstPayment: null };

// What a new company still has to do, worked out from its records each time
// (19 §A3): nothing remembers "you are at step 3", so another phone, or
// another Owner, goes on at the right place. Everything is read in the
// request's organisation (tenant plugin). Reading never writes (correction 10).
class SetupService {
  // null: a company made before Part 8.2 has no setup.
  public async read(organization: SetupOrganization, { _id: userId, googleJoinedAt }: Pick<IUser, "_id" | "googleJoinedAt">): Promise<ISetup | null> {
    const { setup } = organization;
    if (!setup) return null;
    if (setup.finishedAt) return FINISHED;

    const estatesRead = this.estates();
    // Counted, not saved: after 30 days it is over once an estate, a plot and
    // a plan have each existed. Nothing is ever deleted here, so the answer
    // can't turn back.
    const old = utils.addDays(setup.startedAt, SETUP_DAYS).getTime() <= Date.now();
    let plotsEver = true;
    let plansEver = true;
    if (old) {
      const [estates, plot, plan] = await Promise.all([estatesRead, Unit.findOne().setOptions({ withDeleted: true }).select("_id").lean(), PaymentPlan.findOne().setOptions({ withDeleted: true }).select("_id").lean()]);
      plotsEver = Boolean(plot);
      plansEver = Boolean(plan);
      if (estates.length && plotsEver && plansEver) return FINISHED;
    }

    const [estates, payment, imported, colleague, invited, campaign, withoutPassword] = await Promise.all([
      estatesRead,
      Payment.findOne().select("_id").lean(),
      ImportBatch.findOne({ status: ImportBatchStatus.Done }).select("_id").lean(),
      User.findOne({ _id: { $ne: userId }, status: UserStatus.Active }).select("_id").lean(),
      Invitation.findOne({ status: InvitationStatus.Pending, expiresAt: { $gt: new Date() } }).select("_id").lean(),
      Campaign.findOne().select("_id").lean(),
      // Nobody else can be without one: not asked for them.
      googleJoinedAt ? User.exists({ _id: userId, passwordHash: { $exists: false } }) : null,
    ]);
    const active = estates.filter((estate) => !estate.isDeleted && estate.status === EstateStatus.Active);
    const ids = active.map((estate) => estate._id);

    const [plans, approved, firstPayment] = await Promise.all([
      ids.length && plansEver ? aiReadinessService.plansByEstate(ids) : new Map<string, never[]>(),
      // Without a plan the information is never complete: nothing to read.
      ids.length && plansEver ? aiReadinessService.approvedContent(ids) : new Map<string, never>(),
      payment ? null : this.firstPaymentAt(plotsEver),
    ]);

    // Setup goes on with an estate that has a plan, else with any: the one
    // with plots first, and the oldest of them.
    const planned = active.filter((estate) => (plans.get(String(estate._id)) ?? []).some((plan) => plan.isActive));
    const candidates = planned.length ? planned : active;
    const plot =
      candidates.length && plotsEver
        ? await Unit.findOne({ estateId: { $in: candidates.map((estate) => estate._id) } })
            .sort({ estateId: 1 })
            .select("estateId priceMinor")
            .lean()
        : null;
    const estate = candidates.find((one) => plot && one._id.equals(plot.estateId)) ?? candidates[0] ?? null;

    const questions = marketConfig.get(organization.country)?.buyerQuestions ?? [];
    const informed = active.some((one) => {
      const version = approved.get(String(one._id));
      return Boolean(version) && missingItems(version!.content, plans.get(String(one._id)) ?? [], questions).length === 0;
    });

    const skipped = new Set(setup.skipped);
    const state = (step: SetupStep, done: boolean) => (done ? SetupStepState.Done : skipped.has(step) ? SetupStepState.Skipped : SetupStepState.Open);
    // A step that waits for another is skipped with it, and otherwise waits.
    const after = (own: SetupStepState, before: SetupStepState, go: SetupStepState[]) =>
      own !== SetupStepState.Open || go.includes(before) ? own : before === SetupStepState.Skipped ? SetupStepState.Skipped : SetupStepState.Later;

    const info = state(SetupStep.PropertyInfo, informed);
    const salesAi = after(state(SetupStep.SalesAi, active.some((one) => one.ai?.enabled)), info, [SetupStepState.Done]);
    const states: Record<SetupStep, SetupStepState> = {
      [SetupStep.Company]: SetupStepState.Done,
      [SetupStep.Estate]: state(SetupStep.Estate, Boolean(estate)),
      [SetupStep.Units]: state(SetupStep.Units, Boolean(plot)),
      [SetupStep.Plan]: state(SetupStep.Plan, planned.length > 0),
      [SetupStep.FirstPayment]: state(SetupStep.FirstPayment, Boolean(payment)),
      [SetupStep.Team]: state(SetupStep.Team, Boolean(colleague || invited)),
      [SetupStep.PropertyInfo]: info,
      [SetupStep.SalesAi]: salesAi,
      [SetupStep.Campaign]: after(state(SetupStep.Campaign, Boolean(campaign)), salesAi, [SetupStepState.Done, SetupStepState.Skipped]),
      [SetupStep.ReceiptDetails]: state(SetupStep.ReceiptDetails, Boolean(organization.settings?.address && organization.settings?.registrationNumber)),
      [SetupStep.Password]: state(SetupStep.Password, false),
      [SetupStep.Import]: state(SetupStep.Import, Boolean(imported)),
    };

    const order = SETUP_ORDER.filter((step) => step !== SetupStep.Password || withoutPassword);
    return {
      finished: false,
      steps: order.map((step) => ({ step, state: states[step] })),
      next: order.find((step) => states[step] === SetupStepState.Open) ?? null,
      allSet: order.every((step) => states[step] === SetupStepState.Done || (states[step] === SetupStepState.Skipped && !REQUIRED_STEPS.includes(step))),
      estate: estate && { id: String(estate._id), name: estate.name, examplePriceMinor: plot?.priceMinor ?? null },
      firstPayment,
    };
  }

  // "Skip for now", "Ask me again" and "Close": the company's, not one
  // person's. Null when there is no unfinished setup.
  public async change(organizationId: Types.ObjectId, input: IChangeSetupInput) {
    const filter = { _id: organizationId, "setup.startedAt": { $exists: true } };
    if (input.close) return Organization.findOneAndUpdate({ ...filter, "setup.finishedAt": { $exists: false } }, { $set: { "setup.finishedAt": new Date() } }, { returnDocument: "after" });
    const step = input.step!;
    // The sales AI was skipped with its information: asking for it asks for both.
    const again = step === SetupStep.SalesAi ? [step, SetupStep.PropertyInfo] : [step];
    const update = input.skipped ? { $addToSet: { "setup.skipped": step } } : { $pullAll: { "setup.skipped": again } };
    return Organization.findOneAndUpdate(filter, update, { returnDocument: "after" });
  }

  private async estates() {
    return Estate.find().setOptions({ withDeleted: true }).sort({ _id: 1 }).limit(SETUP_ESTATES).select("name status isDeleted ai").lean<SetupEstateRow[]>();
  }

  // Only asked while the company has no payment at all, so any sale there is
  // waits for its first one.
  private async firstPaymentAt(plotsEver: boolean): Promise<IFirstPaymentAt> {
    const [sale, buyer] = await Promise.all([
      plotsEver ? Sale.findOne({ isActive: true }).sort({ saleDate: -1 }).select("buyerId").lean() : null,
      Buyer.findOne().sort({ updatedAt: -1 }).select("name").lean(),
    ]);
    return {
      sale: sale && { id: String(sale._id), buyerId: String(sale.buyerId) },
      buyer: buyer && { id: String(buyer._id), name: buyer.name },
    };
  }
}

export const setupService = new SetupService();
