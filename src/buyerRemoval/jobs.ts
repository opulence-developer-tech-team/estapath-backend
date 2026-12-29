import { Types } from "mongoose";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { auditEventService } from "../auditEvent/service";
import config from "../config";
import { Organization } from "../organization/entity";
import { IOrganization } from "../organization/interface";
import { storedFileService } from "../storedFile/service";
import { ActorType, UnscopedReason } from "../utils/enum";
import Logging from "../utils/loggin";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import { BuyerRemoval } from "./entity";
import { RemovalStep } from "./enum";
import { IBuyerRemoval } from "./interface";
import { removalList } from "./list";
import { importsStillKept } from "./imports";
import { removalSteps } from "./steps";

const DAY_MS = 24 * 60 * 60 * 1000;
const SWEEP_EVERY_MS = 60 * 60 * 1000;
const AGAIN_MS = 60 * 1000;
const STEPS = Object.values(RemovalStep);

/**
 * The rest of a removal (18 §E2): the worker takes one, does its steps, and
 * keeps its place in `step`. `dueAt` is both the queue and the lease: moved
 * five minutes on while it is worked on, so a worker that stopped is taken
 * over; moved to a later day while a shared file waits for its own last day.
 */
class BuyerRemovalJobs {
  private timer: NodeJS.Timeout | null = null;
  private sweepTimer: NodeJS.Timeout | null = null;
  private busy = false;

  public start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), config.buyerRemoval.pollMs);
    this.sweepTimer = setInterval(() => void this.eraseLocked(), SWEEP_EVERY_MS);
    void this.tick();
    void this.eraseLocked();
  }

  public stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.timer = null;
    this.sweepTimer = null;
  }

  // Every removal due by `now`, until none is.
  public async drain(now = () => new Date()) {
    for (let claimed = await this.claim(now()); claimed; claimed = await this.claim(now())) await this.process(claimed, now);
  }

  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.drain();
    } catch (error) {
      Logging.error(`Buyer removals stopped: ${(error as Error).message}`);
    } finally {
      this.busy = false;
    }
  }

  private lease(now: Date) {
    return new Date(now.getTime() + config.buyerRemoval.leaseMs);
  }

  private claim(now: Date) {
    return requestContext.runAsPlatform(() =>
      BuyerRemoval.findOneAndUpdate({ dueAt: { $lte: now } }, { $set: { dueAt: this.lease(now) } }, { returnDocument: "after", sort: { dueAt: 1 } })
        .setOptions({ unscoped: UnscopedReason.SchedulerSweep })
        .lean<IBuyerRemoval>()
    ) as Promise<IBuyerRemoval | null>;
  }

  // Written only while the removal is still where this worker left it: taken
  // over, or started again by a new payment, and this one lets go.
  private async move(removal: IBuyerRemoval, set: Partial<IBuyerRemoval>, unset: Record<string, 1> = {}) {
    const { modifiedCount } = await BuyerRemoval.updateOne({ _id: removal._id, step: removal.step, dueAt: removal.dueAt }, { $set: set, ...(Object.keys(unset).length && { $unset: unset }) });
    Object.assign(removal, set);
    return modifiedCount === 1;
  }

  private async process(removal: IBuyerRemoval, now: () => Date) {
    const { organizationId, requestedBy } = removal;
    await requestContext.runInOrganization(organizationId, async () => {
      try {
        const organization = (await Organization.findById(organizationId)) as IOrganization;
        await this.listed(removal);
        while (removal.step !== RemovalStep.SharedFiles) {
          if (removal.step === RemovalStep.SecondLook) {
            for (const step of Object.values(removalSteps)) await step(removal, organization);
          } else await removalSteps[removal.step](removal, organization);
          const next = STEPS[STEPS.indexOf(removal.step) + 1];
          // The second look waits: a save begun just before the removal can
          // finish 27 seconds after it.
          const waits = next === RemovalStep.SecondLook;
          if (!(await this.move(removal, { step: next, dueAt: this.lease(now()) })) || waits) return;
        }
        await this.finish(removal, now());
      } catch (error) {
        Logging.error(`Buyer removal ${String(removal._id)}: ${removal.step} not finished, tried again in a minute: ${(error as Error).message}`);
        await this.move(removal, { dueAt: new Date(now().getTime() + AGAIN_MS) });
      }
    }, { actorId: requestedBy, actorType: ActorType.System });
  }

  // On the list outside the database. If that store is down the rest still
  // goes on, but the removal isn't finished until it is written.
  private async listed(removal: IBuyerRemoval) {
    if (removal.listedAt) return;
    const { _id, organizationId, buyerId, requestedBy, requestedAt } = removal;
    try {
      await removalList.write({ organizationId: String(organizationId), buyerId: String(buyerId), requestedBy: String(requestedBy), requestedAt: requestedAt.toISOString() });
      const listedAt = new Date();
      await BuyerRemoval.updateOne({ _id }, { $set: { listedAt } });
      removal.listedAt = listedAt;
    } catch (error) {
      Logging.error(`Buyer removal ${String(_id)}: not on the outside list yet: ${(error as Error).message}`);
    }
  }

  private async finish(removal: IBuyerRemoval, now: Date) {
    if (!removal.listedAt) return void (await this.move(removal, { dueAt: new Date(now.getTime() + AGAIN_MS) }));
    const waiting = await importsStillKept(removal.buyerId, removal.importIds);
    if (!waiting.length) return void (await this.move(removal, { finishedAt: now }, { dueAt: 1, sharedUntil: 1 }));
    const last = Math.max(...waiting.map((batch) => (batch.undoneAt ?? batch.importedAt ?? batch.updatedAt).getTime()));
    // The clean-up runs every few hours, so looked at again a day later at most.
    const sharedUntil = new Date(last + config.import.undoDays * DAY_MS);
    await this.move(removal, { sharedUntil, dueAt: sharedUntil > now ? sharedUntil : new Date(now.getTime() + 6 * 60 * 60 * 1000) });
  }

  /** Locked records whose time is up: the photos go, then the names, and the activity log says so. */
  public async eraseLocked(now = new Date()) {
    let erased = 0;
    try {
      const due = (await requestContext.runAsPlatform(() =>
        BuyerRemoval.find({ eraseAt: { $lte: now } }).setOptions({ unscoped: UnscopedReason.SchedulerSweep }).select("organizationId buyerId locked eraseAt").sort({ eraseAt: 1 }).limit(500).lean<IBuyerRemoval[]>()
      )) as IBuyerRemoval[];
      for (const { _id, organizationId, buyerId, locked, eraseAt } of due) {
        try {
          await requestContext.runInOrganization(organizationId, async () => {
            for (const fileId of (locked?.receiptFileIds ?? []) as Types.ObjectId[]) await storedFileService.purge(fileId);
            await transactionUtil.run(async (session) => {
              const { modifiedCount } = await BuyerRemoval.updateOne({ _id, eraseAt }, { $set: { erasedAt: now }, $unset: { locked: 1, eraseAt: 1 } }, { session });
              if (modifiedCount) await auditEventService.record({ action: AuditAction.BuyerRecordErased, entity: AuditEntity.Buyer, entityId: buyerId, actorType: ActorType.System }, session);
            });
          });
          erased++;
        } catch (error) {
          Logging.error(`Locked record of removal ${String(_id)} not erased, tried again in an hour: ${(error as Error).message}`);
        }
      }
    } catch (error) {
      Logging.error(`Locked records were not looked at: ${(error as Error).message}`);
    }
    return erased;
  }
}

export const buyerRemovalJobs = new BuyerRemovalJobs();
