import { Types } from "mongoose";
import config from "../config";
import { ImportBatch } from "../importBatch/entity";
import { ImportBatchStatus } from "../importBatch/enum";
import { ImportRow } from "../importRow/entity";
import { Organization } from "../organization/entity";
import { Payment } from "../payment/entity";
import { UnscopedReason } from "../utils/enum";
import Logging from "../utils/loggin";
import { requestContext } from "../utils/requestContext";
import { StoredFile } from "./entity";
import { StoredFilePurpose } from "./enum";
import { storedFileService } from "./service";

const DAY_MS = 24 * 60 * 60 * 1000;
const EVERY_MS = 6 * 60 * 60 * 1000;
const PAGE = 500;

/**
 * What is kept for a time only (18 §E8, D11): an import's original files go
 * 30 days after it ends, when it can no longer be undone; the names in its
 * trial run go with its rows, at 90; a receipt photo nobody recorded a payment
 * with goes after 30. Found by their own dates, so files stored before this
 * existed go too. Safe to repeat, and to run in two workers.
 */
class FileRetention {
  private timer: NodeJS.Timeout | null = null;

  public start() {
    this.timer = setInterval(() => void this.sweep(), EVERY_MS);
    void this.sweep();
  }

  public stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  public async sweep(now = new Date()) {
    const before = (days: number) => new Date(now.getTime() - days * DAY_MS);
    const done = { files: 0, trialRuns: 0, photos: 0, failed: 0 };
    const each = async <T extends { organizationId: Types.ObjectId }>(rows: T[], what: string, work: (row: T) => Promise<void>) => {
      for (const row of rows) {
        try {
          await requestContext.runInOrganization(row.organizationId, () => work(row));
        } catch (error) {
          // Tried again at the next run (the store may be down).
          done.failed++;
          Logging.error(`Retention: ${what} not finished: ${(error as Error).message}`);
        }
      }
    };
    try {
      await each(await this.ended(before(config.import.undoDays), "filesPurgedAt"), "an import's files", async ({ _id, files }) => {
        for (const { fileId } of files) await storedFileService.purge(fileId);
        await ImportBatch.updateOne({ _id }, { $set: { filesPurgedAt: now } }, { timestamps: false });
        done.files += files.length;
      });
      await each(await this.ended(before(config.import.rowsKeptDays), "namesPurgedAt"), "an import's names", async ({ _id, dryRun, status }) => {
        // Given up: its rows have their own day (09 §7.2).
        if (status !== ImportBatchStatus.Abandoned) await ImportRow.deleteMany({ batchId: _id });
        await ImportBatch.updateOne({ _id }, { $set: { namesPurgedAt: now, ...(dryRun && { "dryRun.buyers": [], "dryRun.errors": [] }), ...(status === ImportBatchStatus.Failed && { status: ImportBatchStatus.Abandoned }) }, $unset: { notice: 1 } }, { timestamps: false });
        done.trialRuns++;
      });
      const organizations = await requestContext.runAsPlatform(() => Organization.find().select("_id").lean());
      await each(organizations.map(({ _id }) => ({ organizationId: _id })), "unused photos", async () => {
        done.photos += await this.unusedPhotos(before(config.storage.unusedReceiptDays));
      });
      Logging.info(`Retention: ${done.files} import files, ${done.trialRuns} trial runs, ${done.photos} unused photos; ${done.failed} to try again`);
    } catch (error) {
      Logging.error(`Retention did not run: ${(error as Error).message}`);
    }
    return done;
  }

  // Imports that ended before that day and still have what is to go. One
  // that failed ends when it was last touched; one given up has ended already.
  private ended(cutoff: Date, notYet: "filesPurgedAt" | "namesPurgedAt") {
    const { Done, Undone, Abandoned, Failed } = ImportBatchStatus;
    return requestContext.runAsPlatform(() =>
      ImportBatch.find({
        [notYet]: { $exists: false },
        "job.state": { $exists: false },
        $or: [{ status: Done, importedAt: { $lt: cutoff } }, { status: Undone, undoneAt: { $lt: cutoff } }, { status: Failed, updatedAt: { $lt: cutoff } }, { status: Abandoned }],
      })
        .setOptions({ unscoped: UnscopedReason.SchedulerSweep })
        .select("organizationId files dryRun.at status")
        .limit(PAGE)
        .lean()
    );
  }

  private async unusedPhotos(cutoff: Date) {
    let count = 0;
    let after: Date | undefined;
    for (;;) {
      const photos = await StoredFile.find({ purpose: StoredFilePurpose.Receipt, createdAt: { $lt: cutoff, ...(after && { $gt: after }) }, purgedAt: { $exists: false } })
        .sort({ createdAt: 1 })
        .limit(PAGE)
        .select("sha256 createdAt")
        .lean();
      if (!photos.length) return count;
      const used = await Payment.find({ receiptHash: { $in: photos.map(({ sha256 }) => sha256) } }).select("receiptFileId").lean();
      const isUsed = new Set(used.map(({ receiptFileId }) => String(receiptFileId)));
      for (const { _id } of photos) {
        if (isUsed.has(String(_id))) continue;
        await storedFileService.purge(_id);
        count++;
      }
      after = photos[photos.length - 1].createdAt;
    }
  }
}

export const fileRetention = new FileRetention();
