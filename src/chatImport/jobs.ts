import config from "../config";
import { Types } from "mongoose";
import { ChatImport } from "./entity";
import { IChatImport } from "./interface";
import { ChatImportStatus, ChatJobKind, ChatJobState, ChatMarker, ChatReadProblem, ChatSenderRole } from "./enum";
import { CHAT_LIMITS } from "./constants";
import { resolveStamp } from "./parse";
import { messageKeys } from "./key";
import { chatImportService } from "./service";
import { chatRead } from "./read";
import { Organization } from "../organization/entity";
import { IOrganization } from "../organization/interface";
import { ImportedMessage } from "../timeline/entity";
import { TimelineActorType, TimelineKind } from "../timeline/enum";
import { AiSuggestion } from "../aiSuggestion/entity";
import { AiSuggestionStatus } from "../aiSuggestion/enum";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { ActorType, UnscopedReason } from "../utils/enum";
import { requestContext } from "../utils/requestContext";
import { zonedTime } from "../utils/zonedTime";
import { AppError, isPassingDatabaseError } from "../utils/error";
import Logging from "../utils/loggin";

const DAY_MS = 24 * 60 * 60 * 1000;
const SWEEP_EVERY_MS = 60 * 60 * 1000;
const BATCH = 500;
// A job not heard from for this long is taken over (as imports, 09 §14).
const LEASE_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 3;

const pad = (value: number) => String(value).padStart(2, "0");
const reason = (error: unknown) => (error instanceof AppError && !isPassingDatabaseError(error) ? error.message : "Something went wrong on our side.");

interface ISavePart {
  seq: number;
  line: number;
  at: Date;
  localMinute: string;
  senderLabel: string;
  role: ChatSenderRole.Buyer | ChatSenderRole.Staff;
  body: string;
  marker?: ChatMarker;
  edited?: boolean;
}

/**
 * A chat import's background work (13 §7): saving its messages, then the AI
 * read; one job at a time per import, the queue kept on the import itself
 * (the 5b pattern). The worker runs it; IMPORT_JOBS_IN_API runs it in the
 * API (e2e). Every job runs as the import's organisation and as the person
 * who confirmed it.
 */
class ChatImportJobs {
  private timer: NodeJS.Timeout | null = null;
  private sweepTimer: NodeJS.Timeout | null = null;
  private claiming = false;

  // The read job is set by slice 3 (13 §7); until then the read ends at review.
  public readHandler: ((chatImport: IChatImport, organization: IOrganization) => Promise<void>) | null = null;

  public start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), config.import.pollMs);
    this.sweepTimer = setInterval(() => void this.sweep(), SWEEP_EVERY_MS);
    void this.tick();
  }

  public stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.timer = null;
    this.sweepTimer = null;
  }

  // A job was just queued: start it now rather than at the next poll.
  public poke() {
    if (this.timer) setImmediate(() => void this.tick());
  }

  // Tests: run every waiting job now.
  public async drain() {
    for (let claimed = await this.claim(); claimed; claimed = await this.claim()) await this.process(claimed);
  }

  private async tick() {
    if (this.claiming) return;
    this.claiming = true;
    try {
      for (let claimed = await this.claim(); claimed; claimed = await this.claim()) await this.process(claimed);
    } catch (error) {
      Logging.error(`Chat import jobs stopped: ${(error as Error).message}`);
    } finally {
      this.claiming = false;
    }
  }

  private async claim() {
    const now = new Date();
    return requestContext.runAsPlatform(() =>
      ChatImport.findOneAndUpdate(
        {
          $or: [
            { "job.state": ChatJobState.Queued },
            { "job.state": ChatJobState.Running, "job.heartbeatAt": { $lt: new Date(now.getTime() - LEASE_MS) } },
          ],
        },
        { $set: { "job.state": ChatJobState.Running, "job.startedAt": now, "job.heartbeatAt": now }, $inc: { "job.attempts": 1 } },
        { returnDocument: "after", sort: { "job.queuedAt": 1 } }
      ).setOptions({ unscoped: UnscopedReason.SchedulerSweep })
    );
  }

  private async process(claimed: IChatImport) {
    const job = claimed.job!;
    await requestContext.runInOrganization(
      claimed.organizationId,
      async () => {
        const chatImport = (await ChatImport.findById(claimed._id)) as IChatImport;
        const organization = (await Organization.findById(chatImport.organizationId)) as IOrganization;
        let retry = false;
        try {
          if (job.kind === ChatJobKind.SaveMessages) await this.saveMessages(chatImport, organization);
          else await this.read(chatImport, organization);
        } catch (error) {
          Logging.error(`Chat import ${String(chatImport._id)} ${job.kind} failed: ${(error as Error).message}`);
          // Passing trouble is tried again, up to three times in all.
          retry = isPassingDatabaseError(error) && job.attempts < MAX_ATTEMPTS;
          if (!retry) await this.failed(chatImport, job.kind, reason(error));
        } finally {
          if (retry) await ChatImport.updateOne({ _id: chatImport._id, "job.queuedAt": job.queuedAt }, { $set: { "job.state": ChatJobState.Queued } });
          else await ChatImport.updateOne({ _id: chatImport._id, "job.queuedAt": job.queuedAt }, { $unset: { job: 1, progress: 1 } });
        }
      },
      { actorType: ActorType.User, actorId: job.by, deadline: undefined }
    );
  }

  private async failed(chatImport: IChatImport, kind: ChatJobKind, message: string) {
    // A failed read leaves the saved messages and ends at review with no
    // suggestions (13 §7); a failed save is a failed import.
    const status = kind === ChatJobKind.Read ? ChatImportStatus.ReadyForReview : ChatImportStatus.Failed;
    // A read that failed can be tried again (Read again), as when the AI is unavailable.
    const problem = kind === ChatJobKind.Read ? { readProblem: ChatReadProblem.Unavailable } : {};
    // Fault 1.1 (correction 2.2): a failed save can't be resumed, so its file
    // (which may still hold "Someone else") is deleted at once; the same chat
    // can be imported again. If the deletion fails, the sweep does it.
    const now = new Date();
    const closing = kind === ChatJobKind.Read ? {} : { closedAt: now, originalPurgeAt: now };
    await ChatImport.updateOne({ _id: chatImport._id, status: { $ne: ChatImportStatus.Removed } }, { $set: { status, notice: message.slice(0, 500), ...problem, ...closing } });
    if (kind !== ChatJobKind.Read) await this.purgeFailed(chatImport._id);
  }

  // The file of a failed import, and the first file if the replacement was
  // stored before the failure. A deletion that fails is left to the sweep.
  private async purgeFailed(id: Types.ObjectId) {
    const row = await ChatImport.findById(id).select("storedFileId status originalPurgedAt").lean();
    if (!row || row.status !== ChatImportStatus.Failed || row.originalPurgedAt) return;
    try {
      await chatImportService.purgeFile(row.storedFileId);
      await ChatImport.updateOne({ _id: id, originalPurgedAt: { $exists: false } }, { $set: { originalPurgedAt: new Date() } });
    } catch (error) {
      Logging.error(`Chat import ${String(id)}: the failed import's file could not be deleted yet; the clean-up will: ${(error as Error).message}`);
    }
  }

  private async heartbeat(chatImport: IChatImport, done: number, total: number) {
    await ChatImport.updateOne({ _id: chatImport._id }, { $set: { progress: { done, total }, "job.heartbeatAt": new Date() } });
  }

  // ---- saving the messages (13 §4.4, §7) -------------------------------------------

  private async saveMessages(start: IChatImport, organization: IOrganization) {
    let chatImport = start;
    if (chatImport.status !== ChatImportStatus.Saving) return;
    const stored = await chatImportService.readChat(chatImport.storedFileId);
    if (!stored) throw new AppError(410, "The chat file is no longer kept. Import the chat again.");
    const roleOf = (index: number) => chatImport.senders[index]?.role;

    // Correction 2.2: once who-is-who is confirmed, the stored file no
    // longer holds "Someone else"; the first file is deleted at once.
    if (!chatImport.othersRemovedAt && chatImport.senders.some((sender) => sender.role === ChatSenderRole.Other)) {
      const kept = { ...stored, messages: stored.messages.filter((message) => roleOf(message.s) !== ChatSenderRole.Other) };
      const file = await chatImportService.storeChat(chatImport.createdBy, kept, chatImport.originalName);
      const swapped = await ChatImport.updateOne({ _id: chatImport._id, storedFileId: chatImport.storedFileId }, { $set: { storedFileId: file._id, othersRemovedAt: new Date() } });
      await chatImportService.purgeFile(swapped.modifiedCount === 1 ? chatImport.storedFileId : file._id);
      chatImport = (await ChatImport.findById(chatImport._id)) as IChatImport;
    }

    const parts: ISavePart[] = [];
    let unreadable = 0;
    const kept = stored.messages.filter((message) => {
      const role = roleOf(message.s);
      return role === ChatSenderRole.Buyer || role === ChatSenderRole.Staff;
    });
    // The most recent 20,000 messages (13 §3.4).
    const overLimit = Math.max(0, kept.length - CHAT_LIMITS.messagesPerImport);
    for (const message of kept.slice(overLimit)) {
      const local = resolveStamp(message.stamp, chatImport.dateOrder);
      if (!local) {
        unreadable++;
        continue;
      }
      const at = zonedTime.localInstant(local.date, local.hour, local.minute, local.second, chatImport.timezone);
      const base = {
        line: message.line,
        at,
        localMinute: `${local.date}T${pad(local.hour)}:${pad(local.minute)}`,
        senderLabel: stored.senders[message.s].label,
        role: roleOf(message.s) as ChatSenderRole.Buyer | ChatSenderRole.Staff,
      };
      // A message over 4,096 characters goes on in "continued" parts: nothing is cut (13 §3.4).
      const chunks = message.text.length > CHAT_LIMITS.messageChars ? message.text.match(new RegExp(`[\\s\\S]{1,${CHAT_LIMITS.messageChars}}`, "g"))! : [message.text];
      chunks.forEach((chunk, index) =>
        parts.push({
          ...base,
          seq: parts.length,
          body: chunk,
          ...(index === 0 ? { ...(message.marker && { marker: message.marker }), ...(message.edited && { edited: true }) } : { marker: ChatMarker.Continued }),
        })
      );
    }
    const keys = messageKeys(
      String(chatImport.buyerId),
      parts.map((part) => ({ localMinute: part.localMinute, sender: part.senderLabel, text: part.body || `[${part.marker ?? ""}]` }))
    );
    const others = await chatImportService.activeImportIds(chatImport.buyerId, chatImport._id);
    await this.heartbeat(chatImport, 0, parts.length);
    for (let from = 0; from < parts.length; from += BATCH) {
      const batch = parts.slice(from, from + BATCH);
      const batchKeys = keys.slice(from, from + BATCH);
      const already = new Set<string>(
        others.length ? await ImportedMessage.distinct("messageKey", { buyerId: chatImport.buyerId, messageKey: { $in: batchKeys }, chatImportId: { $in: others } }) : []
      );
      const docs = batch
        .map((part, index) => ({ part, key: batchKeys[index] }))
        .filter(({ key }) => !already.has(key))
        .map(({ part, key }) => ({
          kind: TimelineKind.ImportedMessage,
          buyerId: chatImport.buyerId,
          occurredAt: part.at,
          actorType: TimelineActorType.System,
          chatImportId: chatImport._id,
          seq: part.seq,
          lineNumber: part.line,
          senderLabel: part.senderLabel,
          senderRole: part.role,
          body: part.body,
          ...(part.marker && { marker: part.marker }),
          ...(part.edited && { edited: true }),
          messageKey: key,
        }));
      if (docs.length) {
        try {
          await ImportedMessage.insertMany(docs, { ordered: false });
        } catch (error) {
          // A retried job: messages this import already saved are duplicates.
          const writeErrors = (error as { writeErrors?: { code?: number; err?: { code?: number } }[] }).writeErrors ?? [];
          const onlyDuplicates = writeErrors.length > 0 && writeErrors.every((item) => (item.code ?? item.err?.code) === 11000);
          if (!onlyDuplicates) throw error;
        }
      }
      await this.heartbeat(chatImport, Math.min(from + BATCH, parts.length), parts.length);
    }

    const added = await ImportedMessage.countDocuments({ chatImportId: chatImport._id });
    const times = parts.map((part) => part.at.getTime());
    const now = new Date();
    const nothingNew = added === 0;
    const set: Record<string, unknown> = {
      "counts.added": added,
      "counts.alreadySaved": parts.length - added,
      "counts.overLimit": overLimit,
      "counts.unreadable": chatImport.counts.unreadable + unreadable,
      ...(times.length && { firstMessageAt: new Date(Math.min(...times)), lastMessageAt: new Date(Math.max(...times)) }),
    };
    if (nothingNew) {
      // A repeat with nothing new: no AI read (13 §4.4).
      Object.assign(set, { status: ChatImportStatus.Reviewed, reviewedAt: now, closedAt: now, originalPurgeAt: new Date(now.getTime() + CHAT_LIMITS.purgeDays * DAY_MS), notice: "Nothing new: every message in this chat was already saved." });
    } else {
      Object.assign(set, { status: ChatImportStatus.Reading, job: { kind: ChatJobKind.Read, state: ChatJobState.Queued, by: chatImport.job?.by ?? chatImport.createdBy, queuedAt: new Date(now.getTime() + 1), attempts: 0 } });
    }
    await ChatImport.updateOne({ _id: chatImport._id, status: ChatImportStatus.Saving }, { $set: set });
    const saved = (await ChatImport.findById(chatImport._id)) as IChatImport;
    await chatImportService.recordImported(saved);
    await auditEventService.record({ action: AuditAction.ChatImportSaved, entity: AuditEntity.ChatImport, entityId: saved._id, details: { buyerId: String(saved.buyerId), added, alreadySaved: parts.length - added } });
  }

  // ---- the AI read (13 §7) ------------------------------------------------------

  private async read(chatImport: IChatImport, organization: IOrganization) {
    if (chatImport.status !== ChatImportStatus.Reading) return;
    if (this.readHandler) return this.readHandler(chatImport, organization);
    await chatRead.run(chatImport, organization);
  }

  // ---- the sweep (13 §4.6, Q49, correction 2.2) ---------------------------------------

  public async sweep(now = new Date()) {
    try {
      const cutoff = new Date(now.getTime() - CHAT_LIMITS.abandonDays * DAY_MS);
      const unscoped = <T>(fn: () => T) => requestContext.runAsPlatform(fn);
      // Who-is-who never confirmed: abandoned, and its file (which still
      // holds "Someone else") deleted in the same sweep.
      const unconfirmed = await unscoped(() =>
        ChatImport.find({ status: ChatImportStatus.Parsed, updatedAt: { $lt: cutoff } }).setOptions({ unscoped: UnscopedReason.SchedulerSweep }).select("_id organizationId").limit(200).lean()
      );
      for (const row of unconfirmed) {
        await requestContext.runInOrganization(row.organizationId, async () => {
          const abandoned = await ChatImport.findOneAndUpdate(
            { _id: row._id, status: ChatImportStatus.Parsed },
            { $set: { status: ChatImportStatus.Abandoned, closedAt: now, originalPurgeAt: now } },
            { returnDocument: "after" }
          );
          if (!abandoned) return;
          await chatImportService.purgeFile(abandoned.storedFileId);
          await ChatImport.updateOne({ _id: abandoned._id }, { $set: { originalPurgedAt: new Date() } });
          await auditEventService.record({ action: AuditAction.ChatImportAbandoned, entity: AuditEntity.ChatImport, entityId: abandoned._id, details: { buyerId: String(abandoned.buyerId), confirmed: false } });
        });
      }
      // Saved, but nobody reviewed it: abandoned; the file goes 30 days later.
      const unreviewed = await unscoped(() =>
        ChatImport.find({ status: ChatImportStatus.ReadyForReview, updatedAt: { $lt: cutoff }, "job.state": { $exists: false } })
          .setOptions({ unscoped: UnscopedReason.SchedulerSweep })
          .select("_id organizationId")
          .limit(200)
          .lean()
      );
      for (const row of unreviewed) {
        await requestContext.runInOrganization(row.organizationId, async () => {
          const abandoned = await ChatImport.findOneAndUpdate(
            { _id: row._id, status: ChatImportStatus.ReadyForReview },
            { $set: { status: ChatImportStatus.Abandoned, closedAt: now, originalPurgeAt: new Date(now.getTime() + CHAT_LIMITS.purgeDays * DAY_MS) } },
            { returnDocument: "after" }
          );
          if (!abandoned) return;
          if (abandoned.aiSuggestionIds.length) {
            await AiSuggestion.updateMany({ _id: { $in: abandoned.aiSuggestionIds }, status: AiSuggestionStatus.Pending }, { $set: { status: AiSuggestionStatus.Expired } });
          }
          await auditEventService.record({ action: AuditAction.ChatImportAbandoned, entity: AuditEntity.ChatImport, entityId: abandoned._id, details: { buyerId: String(abandoned.buyerId), confirmed: true } });
        });
      }
      // Fault 1.1: a failed save from before the fix has no purge date; it
      // gets one now, so its file goes below.
      await unscoped(() =>
        ChatImport.updateMany(
          { status: ChatImportStatus.Failed, originalPurgeAt: { $exists: false }, originalPurgedAt: { $exists: false } },
          { $set: { closedAt: now, originalPurgeAt: now } }
        ).setOptions({ unscoped: UnscopedReason.SchedulerSweep })
      );
      // Q49: the file 30 days after review (or abandonment), at once for a
      // failed save, and any removal or failure whose file couldn't be
      // deleted at the time.
      const due = await unscoped(() =>
        ChatImport.find({ originalPurgeAt: { $lte: now }, originalPurgedAt: { $exists: false } })
          .setOptions({ unscoped: UnscopedReason.SchedulerSweep })
          .select("_id organizationId storedFileId")
          .limit(500)
          .lean()
      );
      for (const row of due) {
        await requestContext.runInOrganization(row.organizationId, async () => {
          await chatImportService.purgeFile(row.storedFileId);
          await ChatImport.updateOne({ _id: row._id, originalPurgedAt: { $exists: false } }, { $set: { originalPurgedAt: new Date() } });
        });
      }
    } catch (error) {
      Logging.error(`Chat import clean-up did not run: ${(error as Error).message}`);
    }
  }
}

export const chatImportJobs = new ChatImportJobs();
