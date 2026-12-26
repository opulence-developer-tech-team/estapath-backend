import { transactionUtil } from "../utils/transaction";
import crypto from "node:crypto";
import { ClientSession, Types } from "mongoose";
import { ChatImport } from "./entity";
import { IChatImport, IChatImportCounts, IChatSender, IConfirmChatInput, IPublicChatImport, IPublicChatSuggestion, IPublicImportedMessage, IStoredChat } from "./interface";
import { IAiSuggestion } from "../aiSuggestion/interface";
import { ChatImportSource, ChatImportStatus, ChatJobKind, ChatJobState, ChatSenderRole, DateOrderFrom } from "./enum";
import { CHAT_LIMITS, REMOVED_MESSAGE, REMOVED_WORDS, SAVED_STATUSES } from "./constants";
import { chatParser } from "./parse";
import { savePartsOf } from "./parts";
import { chatText, NOT_A_CHAT } from "./zip";
import { maskBody, readLabel } from "./mask";
import { IBuyer } from "../buyer/interface";
import { buyerService } from "../buyer/service";
import { IUser } from "../user/interface";
import { Role } from "../user/enum";
import { userService } from "../user/service";
import { IOrganization } from "../organization/interface";
import { marketConfig } from "../config/market";
import { DateOrder } from "../importBatch/enum";
import { StoredFile } from "../storedFile/entity";
import { ScanStatus, StoredFilePurpose } from "../storedFile/enum";
import { STORED_FILE_LIMITS } from "../storedFile/constants";
import { storageUtil } from "../utils/storage";
import { requestContext } from "../utils/requestContext";
import { AppError } from "../utils/error";
import { MessageResponse } from "../utils/enum";
import { cursorUtil } from "../utils/cursor";
import { ImportedMessage, SystemEvent } from "../timeline/entity";
import { SystemEventType, TimelineActorType, TimelineKind } from "../timeline/enum";
import { IImportedMessage } from "../timeline/interface";
import { timelineService } from "../timeline/service";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { nameReason } from "../receipt/match";
import { MatchReasonKind } from "../receipt/interface";
import { AiSuggestion } from "../aiSuggestion/entity";
import { aiSuggestionService } from "../aiSuggestion/service";
import { AiSuggestionKind, AiSuggestionStatus } from "../aiSuggestion/enum";
import { Buyer } from "../buyer/entity";
import Logging from "../utils/loggin";

const NOT_FOUND = "Chat import not found.";
const DAY_MS = 24 * 60 * 60 * 1000;
const JSON_MIME = "application/json";
// Messages one import keeps before saving (13 §3.4).
const emptyCounts = (): IChatImportCounts => ({
  lines: 0,
  messages: 0,
  continuations: 0,
  media: 0,
  deleted: 0,
  missedCalls: 0,
  system: 0,
  unreadable: 0,
  others: 0,
  added: 0,
  alreadySaved: 0,
  overLimit: 0,
  mediaLeftOut: 0,
  otherTextLeftOut: 0,
});

const sha256 = (data: Buffer | string) => crypto.createHash("sha256").update(data).digest("hex");

const dateText = (at: Date, timeZone: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone }).format(at);

// Statuses whose import's messages are on the buyer (all but those with
// none saved, and removed ones): the imported-messages view, the AI read and
// the word check use only these (13 §4.4, §4.9).
const WITH_MESSAGES = { $nin: [ChatImportStatus.Parsed, ChatImportStatus.Discarded, ChatImportStatus.Removed] };

// The buyer's removed imports, for the cards (fault 1.2, final fix 1.2).
interface IRemoved {
  imports: Set<string>;
  messages: Set<string>;
  accepted: Pick<IAiSuggestion, "kind" | "chat" | "editedChat">[];
}
interface IRemovedView extends IRemoved {
  // The import's read covered a removed import's messages.
  readFromRemoved: boolean;
}

class ChatImportService {
  // ---- the file ----------------------------------------------------------------

  public async storeChat(user: Types.ObjectId, chat: IStoredChat, name?: string) {
    const bytes = Buffer.from(JSON.stringify(chat), "utf8");
    const storageKey = `org/${String(requestContext.getOrganizationId())}/${StoredFilePurpose.ChatExport}/${crypto.randomUUID()}`;
    await storageUtil.put(storageKey, bytes);
    try {
      return await StoredFile.create({
        purpose: StoredFilePurpose.ChatExport,
        storageKey,
        originalName: name?.slice(0, STORED_FILE_LIMITS.originalName),
        mimeType: JSON_MIME,
        sizeBytes: bytes.length,
        sha256: sha256(bytes),
        uploadedBy: user,
        scanStatus: ScanStatus.Clean,
      });
    } catch (error) {
      await storageUtil.remove(storageKey);
      throw error;
    }
  }

  public async readChat(fileId: Types.ObjectId): Promise<IStoredChat | null> {
    const file = await StoredFile.findById(fileId).lean();
    if (!file || file.purgedAt) return null;
    const bytes = await storageUtil.get(file.storageKey);
    return bytes ? (JSON.parse(bytes.toString("utf8")) as IStoredChat) : null;
  }

  // The bytes go and the record says so; a missing object counts as gone
  // (repeatable, 13 §4.6).
  public async purgeFile(fileId: Types.ObjectId) {
    const file = await StoredFile.findById(fileId).select("storageKey purgedAt").lean();
    if (!file || file.purgedAt) return;
    await storageUtil.remove(file.storageKey);
    await StoredFile.updateOne({ _id: fileId, purgedAt: { $exists: false } }, { $set: { purgedAt: new Date() } });
  }

  // ---- loading, with the buyer's scope -----------------------------------------

  // An import of a buyer this person may work with, or 404.
  public async findForUser(id: string | Types.ObjectId, user: IUser, session?: ClientSession) {
    const chatImport = await ChatImport.findById(id).session(session ?? null);
    if (!chatImport) throw new AppError(404, NOT_FOUND);
    const buyer = await buyerService.findForUser(chatImport.buyerId, user, session);
    if (!buyer) throw new AppError(404, NOT_FOUND);
    return { chatImport, buyer };
  }

  public async buyerFor(buyerId: string, user: IUser) {
    const buyer = await buyerService.findForUser(buyerId, user);
    if (!buyer) throw new AppError(404, "Buyer not found.");
    return buyer;
  }

  // The buyer's imports whose messages count (13 §4.4, §4.9).
  public async activeImportIds(buyerId: Types.ObjectId, except?: Types.ObjectId) {
    const rows = await ChatImport.find({ buyerId, status: WITH_MESSAGES, ...(except && { _id: { $ne: except } }) })
      .select("_id")
      .lean();
    return rows.map((row) => row._id);
  }

  // ---- upload --------------------------------------------------------------------

  public async upload(user: IUser, organization: IOrganization, buyerId: string, input: { bytes?: Buffer; text?: string; name?: string }) {
    const buyer = await this.buyerFor(buyerId, user);
    const since = new Date(Date.now() - DAY_MS);
    if ((await ChatImport.countDocuments({ buyerId: buyer._id, createdAt: { $gte: since } })) >= CHAT_LIMITS.importsPerBuyerPerDay) {
      throw new AppError(429, `${CHAT_LIMITS.importsPerBuyerPerDay} chats have been imported for this buyer today. Try again tomorrow.`);
    }

    let text: string;
    let source: ChatImportSource;
    let fileSha256: string;
    let mediaLeftOut = 0;
    let otherTextLeftOut = 0;
    if (input.bytes) {
      const read = chatText(input.bytes);
      text = read.text;
      source = read.zip ? ChatImportSource.Zip : ChatImportSource.File;
      fileSha256 = sha256(input.bytes);
      mediaLeftOut = read.mediaLeftOut;
      otherTextLeftOut = read.otherTextLeftOut;
    } else {
      text = input.text ?? "";
      source = ChatImportSource.Paste;
      if (!chatParser.looksLikeChat(text)) throw new AppError(415, NOT_A_CHAT);
      fileSha256 = sha256(text.normalize("NFC").replace(/\r\n?/g, "\n").trim());
    }
    const chat = chatParser.parse(text);
    if (chat.messages.length === 0) throw new AppError(415, NOT_A_CHAT);
    if (chat.senders.length > CHAT_LIMITS.senders) throw new AppError(413, `This chat has more than ${CHAT_LIMITS.senders} people in it. Export a smaller chat.`);

    const senders = await this.suggestRoles(chat.senders, buyer, organization);
    const marketOrder = marketConfig.get(organization.country)?.dateOrder ?? DateOrder.DayFirst;
    const stored: IStoredChat = {
      v: 1,
      format: chat.format,
      senders: senders.map((sender) => ({ label: sender.label, count: sender.messageCount })),
      messages: chat.messages.map((message) => ({
        seq: message.seq,
        line: message.line,
        span: message.span,
        s: chat.senders.findIndex((sender) => sender.label === message.sender),
        stamp: message.stamp,
        text: maskBody(message.text),
        ...(message.marker && { marker: message.marker }),
        ...(message.edited && { edited: true }),
      })),
      unreadable: chat.unreadable.map((line) => ({ line: line.line, text: maskBody(line.text) })),
    };
    await this.refuseAlreadyImported(buyer, fileSha256, organization, stored);
    const file = await this.storeChat(user._id, stored, input.name);
    try {
      const chatImport = await ChatImport.create({
        buyerId: buyer._id,
        createdBy: user._id,
        source,
        originalName: input.name?.slice(0, 200),
        fileSha256,
        storedFileId: file._id,
        status: ChatImportStatus.Parsed,
        format: chat.format ?? undefined,
        group: chat.group,
        dateOrder: chat.fileDateOrder ?? marketOrder,
        dateOrderFrom: chat.fileDateOrder ? DateOrderFrom.File : DateOrderFrom.Market,
        dateExample: chat.dateExample ?? undefined,
        timezone: organization.timezone,
        senders,
        counts: {
          ...emptyCounts(),
          lines: chat.counts.lines,
          messages: chat.counts.messages,
          continuations: chat.counts.continuations,
          media: chat.counts.media,
          deleted: chat.counts.deleted,
          missedCalls: chat.counts.missedCalls,
          system: chat.counts.system,
          unreadable: chat.counts.unreadable,
          overLimit: Math.max(0, chat.counts.messages - CHAT_LIMITS.messagesPerImport),
          mediaLeftOut,
          otherTextLeftOut,
        },
        unreadableLines: chat.unreadable.map((line) => line.line).slice(0, CHAT_LIMITS.unreadableKept),
      });
      await auditEventService.record({
        action: AuditAction.ChatImportUploaded,
        entity: AuditEntity.ChatImport,
        entityId: chatImport._id,
        details: { buyerId: String(buyer._id), source, messages: chat.counts.messages, senders: senders.length },
      });
      return { chatImport, buyer };
    } catch (error) {
      await this.purgeFile(file._id);
      throw error;
    }
  }

  // Correction 2.4: only an earlier import of the same file for this buyer
  // that saved its messages and isn't removed stops it. A discarded,
  // abandoned, failed or removed one doesn't.
  // The same file is stopped only while every message it would save still
  // shows on the buyer (13 §4.4, correction 2.4, fault 1.3): after an
  // import is removed, a longer export that also held its messages is let
  // in again, and adds only the missing ones. An earlier import still saving
  // stops it as before. No extra query unless the same file was imported.
  private async refuseAlreadyImported(buyer: IBuyer, fileSha256: string, organization: IOrganization, stored: IStoredChat) {
    const earlier = await ChatImport.findOne({ buyerId: buyer._id, fileSha256, status: { $in: SAVED_STATUSES } })
      .sort({ createdAt: -1 })
      .select("_id createdAt status senders dateOrder timezone")
      .lean();
    if (!earlier) return;
    if (earlier.status !== ChatImportStatus.Saving) {
      const roleByLabel = new Map(earlier.senders.map((sender) => [sender.label, sender.role]));
      const { keys } = savePartsOf(stored, {
        buyerId: String(buyer._id),
        roles: stored.senders.map((sender) => roleByLabel.get(sender.label)),
        dateOrder: earlier.dateOrder,
        timezone: earlier.timezone,
      });
      const wanted = new Set(keys);
      const showing = wanted.size
        ? await ImportedMessage.distinct("messageKey", { buyerId: buyer._id, messageKey: { $in: [...wanted] }, chatImportId: { $in: await this.activeImportIds(buyer._id) } })
        : [];
      if (showing.length < wanted.size) return;
    }
    throw new AppError(409, `This chat was already imported on ${dateText(earlier.createdAt, organization.timezone)}. Nothing new.`, MessageResponse.Conflict, {
      chatImport: { id: String(earlier._id), status: earlier.status },
    });
  }

  // 13 §4.3: the buyer by the same number or name; the team by a member's
  // name or number. Exactly one buyer is suggested, a number first.
  private async suggestRoles(senders: { label: string; count: number }[], buyer: IBuyer, organization: IOrganization): Promise<IChatSender[]> {
    const team = await userService.listTeam();
    const labels = senders.map((sender) => ({ sender, read: readLabel(sender.label, organization.country) }));
    const byNumber = labels.find(({ read }) => read.e164 && read.e164 === buyer.phoneE164);
    const byName = byNumber ? undefined : labels.filter(({ sender }) => nameReason(sender.label, buyer.name)?.kind === MatchReasonKind.SameName);
    const buyerLabel = byNumber?.sender.label ?? (byName && byName.length === 1 ? byName[0].sender.label : undefined);
    return labels.map(({ sender, read }) => {
      const base = { label: read.stored.slice(0, CHAT_LIMITS.senderLabel), messageCount: sender.count };
      if (sender.label === buyerLabel) return { ...base, suggestedRole: ChatSenderRole.Buyer, why: byNumber ? "Same number as this buyer" : "Same name as this buyer" };
      const member = team.find(
        (user) => (read.e164 && user.phoneE164 === read.e164) || nameReason(sender.label.replace(/\s*\([^)]*\)\s*$/, ""), `${user.firstName} ${user.lastName}`)?.kind === MatchReasonKind.SameName
      );
      if (member) return { ...base, suggestedRole: ChatSenderRole.Staff, why: read.e164 ? "Same number as a team member" : `Same name as ${member.firstName} on your team` };
      return base;
    });
  }

  // ---- confirm, discard, remove ----------------------------------------------------

  public async confirm(user: IUser, id: string, input: IConfirmChatInput) {
    const { chatImport, buyer } = await this.findForUser(id, user);
    // The same confirm sent again gets the import as it is (13 §7).
    if (chatImport.status !== ChatImportStatus.Parsed) {
      if (SAVED_STATUSES.includes(chatImport.status) && chatImport.confirmedBy && String(chatImport.confirmedBy) === String(user._id)) return { chatImport, buyer };
      throw new AppError(409, this.notParsed(chatImport.status));
    }
    const roles = new Map<number, ChatSenderRole>();
    for (const { index, role } of input.roles) {
      if (index < 0 || index >= chatImport.senders.length || roles.has(index)) throw new AppError(400, "Choose who each person in the chat is.");
      roles.set(index, role);
    }
    if (roles.size !== chatImport.senders.length) throw new AppError(400, "Choose who each person in the chat is.");
    const buyers = [...roles.values()].filter((role) => role === ChatSenderRole.Buyer).length;
    if (buyers !== 1) throw new AppError(400, "Choose exactly one person as the buyer.");
    if (input.dateOrder && chatImport.dateOrderFrom === DateOrderFrom.File && input.dateOrder !== chatImport.dateOrder) {
      throw new AppError(400, "The dates in this chat can only be read one way.");
    }
    if (input.timezone && !Intl.supportedValuesOf("timeZone").includes(input.timezone)) throw new AppError(400, "Choose a time zone from the list.");

    // The fields by name: spreading a Mongoose subdocument copies its internals, not its values.
    const senders: IChatSender[] = chatImport.senders.map((sender, index) => ({
      label: sender.label,
      messageCount: sender.messageCount,
      ...(sender.suggestedRole && { suggestedRole: sender.suggestedRole }),
      ...(sender.why && { why: sender.why }),
      role: roles.get(index),
    }));
    const others = senders.reduce((total, sender) => total + (sender.role === ChatSenderRole.Other ? sender.messageCount : 0), 0);
    const now = new Date();
    const job = { kind: ChatJobKind.SaveMessages, state: ChatJobState.Queued, by: user._id, queuedAt: now, attempts: 0 };
    let updated: IChatImport | null;
    try {
      updated = await ChatImport.findOneAndUpdate(
        { _id: chatImport._id, status: ChatImportStatus.Parsed },
        {
          $set: {
            status: ChatImportStatus.Saving,
            senders,
            "counts.others": others,
            ...(input.dateOrder && chatImport.dateOrderFrom !== DateOrderFrom.File && { dateOrder: input.dateOrder, dateOrderFrom: DateOrderFrom.Person }),
            ...(input.timezone && { timezone: input.timezone }),
            confirmedAt: now,
            confirmedBy: user._id,
            job,
            progress: { done: 0, total: 0 },
          },
        },
        { returnDocument: "after" }
      );
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw new AppError(409, "Another chat for this buyer is being saved. Try again in a minute.");
      throw error;
    }
    if (!updated) throw new AppError(409, this.notParsed((await ChatImport.findById(chatImport._id).select("status").lean())?.status));
    await auditEventService.record({
      action: AuditAction.ChatImportConfirmed,
      entity: AuditEntity.ChatImport,
      entityId: updated._id,
      details: { buyerId: String(buyer._id), buyers: 1, staff: senders.filter((sender) => sender.role === ChatSenderRole.Staff).length, others: senders.filter((sender) => sender.role === ChatSenderRole.Other).length },
    });
    const { chatImportJobs } = await import("./jobs");
    chatImportJobs.poke();
    return { chatImport: updated, buyer };
  }

  private notParsed(status?: ChatImportStatus) {
    if (status === ChatImportStatus.Discarded) return "This import was discarded. Import the chat again.";
    if (status === ChatImportStatus.Abandoned) return "This import was left unfinished for 14 days. Import the chat again.";
    if (status === ChatImportStatus.Removed) return "This import was removed.";
    return "These messages are already saved.";
  }

  // Before confirming: nothing was saved, so the file goes at once (13 §4.6).
  public async discard(user: IUser, id: string) {
    const { chatImport, buyer } = await this.findForUser(id, user);
    if (chatImport.status === ChatImportStatus.Discarded) return { chatImport, buyer };
    const now = new Date();
    const updated = await ChatImport.findOneAndUpdate(
      { _id: chatImport._id, status: ChatImportStatus.Parsed },
      { $set: { status: ChatImportStatus.Discarded, closedAt: now, originalPurgeAt: now } },
      { returnDocument: "after" }
    );
    if (!updated) throw new AppError(409, "These messages are already saved. Use Remove this import instead.");
    await this.purgeFile(updated.storedFileId);
    await ChatImport.updateOne({ _id: updated._id }, { $set: { originalPurgedAt: new Date() } });
    await auditEventService.record({ action: AuditAction.ChatImportDiscarded, entity: AuditEntity.ChatImport, entityId: updated._id, details: { buyerId: String(buyer._id) } });
    return { chatImport: (await ChatImport.findById(updated._id))!, buyer };
  }

  // Who may remove (13 §4.9): an Owner/Admin, or the rep who made the import
  // while the buyer is theirs (the scope check already passed).
  public canRemove(user: IUser, chatImport: Pick<IChatImport, "createdBy" | "status">) {
    if (![...SAVED_STATUSES, ChatImportStatus.Failed, ChatImportStatus.Abandoned].includes(chatImport.status)) return false;
    return user.role === Role.OwnerAdmin || String(chatImport.createdBy) === String(user._id);
  }

  // ---- reading -----------------------------------------------------------------

  public async listForBuyer(buyer: IBuyer) {
    return ChatImport.find({ buyerId: buyer._id, status: { $ne: ChatImportStatus.Discarded } })
      .sort({ createdAt: -1 })
      .limit(20);
  }

  // 13 §4.5: newest first, 50 a page, only the buyer's imports that are not
  // removed, merged in order on (chatImportId, occurredAt).
  // The buyer's own latest words, from imports still kept: to tell which
  // language they write in (15 §6.6). Never a rep's.
  public async buyersOwnWords(buyerId: Types.ObjectId, limit: number): Promise<string[]> {
    const importIds = await this.activeImportIds(buyerId);
    if (!importIds.length) return [];
    const rows = await ImportedMessage.find({ chatImportId: { $in: importIds }, senderRole: ChatSenderRole.Buyer }).sort({ occurredAt: -1, _id: -1 }).limit(limit).select("body").lean<Pick<IImportedMessage, "body">[]>();
    return rows.map((row) => row.body);
  }

  /**
   * For a drafted message (15 §6.7): the buyer's own latest words from
   * imports still kept, those imports, and the next actions accepted from
   * removed ones, whose words must not come back.
   */
  public async forDraft(buyerId: Types.ObjectId, limit: number): Promise<{ importIds: string[]; messages: { id: string; body: string }[]; removedActions: string[] }> {
    const imports = await ChatImport.find({ buyerId, status: { $nin: [ChatImportStatus.Parsed, ChatImportStatus.Discarded] } }).select("_id status").lean();
    const removed = imports.filter((row) => row.status === ChatImportStatus.Removed).map((row) => row._id);
    const kept = imports.filter((row) => row.status !== ChatImportStatus.Removed).map((row) => row._id);
    const [messages, accepted] = await Promise.all([
      kept.length
        ? ImportedMessage.find({ chatImportId: { $in: kept }, senderRole: ChatSenderRole.Buyer }).sort({ occurredAt: -1, _id: -1 }).limit(limit).select("body").lean<Pick<IImportedMessage, "_id" | "body">[]>()
        : [],
      removed.length
        ? AiSuggestion.find({ "chat.chatImportId": { $in: removed }, kind: AiSuggestionKind.NextAction, status: { $in: [AiSuggestionStatus.Accepted, AiSuggestionStatus.Edited] } }).select("chat editedChat").lean<Pick<IAiSuggestion, "chat" | "editedChat">[]>()
        : [],
    ]);
    return {
      importIds: kept.map(String).sort(),
      messages: messages.map((row) => ({ id: String(row._id), body: row.body })),
      removedActions: accepted.flatMap((row) => [row.editedChat?.nextAction, row.chat?.proposal.nextAction]).filter((text): text is string => Boolean(text)),
    };
  }

  public async messagesPage(buyer: IBuyer, limit: number, cursor?: string) {
    const importIds = await this.activeImportIds(buyer._id);
    const rows = importIds.length
      ? await ImportedMessage.find({ chatImportId: { $in: importIds }, ...cursorUtil.beforeBounded("occurredAt", cursor) })
          .sort({ occurredAt: -1, _id: -1 })
          .limit(limit + 1)
          .lean<IImportedMessage[]>()
      : [];
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      messages: page.map((row) => this.messageToPublic(row)),
      nextCursor: rows.length > limit && last ? cursorUtil.encode(last.occurredAt, last._id) : null,
    };
  }

  public messageToPublic(row: IImportedMessage): IPublicImportedMessage {
    return {
      id: String(row._id),
      chatImportId: String(row.chatImportId),
      sentAt: row.occurredAt,
      senderLabel: row.senderLabel,
      senderRole: row.senderRole,
      body: row.body,
      ...(row.marker && { marker: row.marker }),
      ...(row.edited && { edited: true }),
    };
  }

  // The ids whose names an import shows.
  public peopleOf(chatImport: IChatImport) {
    return [chatImport.createdBy, ...(chatImport.removedBy ? [chatImport.removedBy] : [])];
  }

  // No query when the import never had a suggestion (an earlier read's
  // count only after Read again, which sets slotBase).
  private hadSuggestions(chatImport: Pick<IChatImport, "aiSuggestionIds" | "slotBase">) {
    return chatImport.aiSuggestionIds.length > 0 || chatImport.slotBase !== undefined;
  }

  // The import's cards (13 §10 step 4), in slot order; those withdrawn (the
  // import removed, or read again) are left out.
  public async suggestionsOf(chatImport: Pick<IChatImport, "_id" | "aiSuggestionIds" | "slotBase">) {
    if (!this.hadSuggestions(chatImport)) return [];
    return AiSuggestion.find({ "chat.chatImportId": chatImport._id, status: { $ne: AiSuggestionStatus.Expired } })
      .sort({ "chat.slot": 1 })
      .limit(CHAT_LIMITS.suggestions * 3)
      .lean<IAiSuggestion[]>();
  }

  // Which of the cards' quoted messages belong to a removed import
  // (correction 2.1, fault 1.2), which imports are removed, and the words
  // the removed imports' accepted cards put on the buyer (final fix 1.2:
  // a later card's Current value may hold them). No query when there is no
  // card; two more only when the buyer has a removed import: its messages
  // among the quotes, and its accepted cards (by the chat_suggestion_slot
  // index).
  public async removedOf(chatImport: Pick<IChatImport, "buyerId">, suggestions: IAiSuggestion[]): Promise<IRemoved> {
    const none: IRemoved = { imports: new Set(), messages: new Set(), accepted: [] };
    if (!suggestions.length) return none;
    const removed = await ChatImport.find({ buyerId: chatImport.buyerId, status: ChatImportStatus.Removed }).select("_id").lean();
    if (!removed.length) return none;
    const removedIds = removed.map((row) => row._id);
    const quoted = suggestions.flatMap((suggestion) => suggestion.chat?.quotes.map((quote) => quote.eventId) ?? []);
    const messages = quoted.length ? await ImportedMessage.find({ _id: { $in: quoted }, chatImportId: { $in: removedIds } }).select("_id").lean() : [];
    const withBefore = suggestions.some((suggestion) => suggestion.chat?.before !== undefined && suggestion.chat.before !== null);
    const accepted = withBefore
      ? await AiSuggestion.find({ "chat.chatImportId": { $in: removedIds }, status: { $in: [AiSuggestionStatus.Accepted, AiSuggestionStatus.Edited] } })
          .select("kind chat.proposal editedChat")
          .lean<Pick<IAiSuggestion, "kind" | "chat" | "editedChat">[]>()
      : [];
    return { imports: new Set(removedIds.map(String)), messages: new Set(messages.map((row) => String(row._id))), accepted };
  }

  public publicSuggestion(suggestion: IAiSuggestion, names: Map<string, string>, removed?: IRemovedView): IPublicChatSuggestion {
    const chat = suggestion.chat!;
    const expired = suggestion.status === AiSuggestionStatus.Pending && suggestion.expiresAt <= new Date();
    // A removed message is never read back: its quote says "Message removed",
    // and the card's own words and figures made from it are left out. The
    // stored suggestion keeps them, for the record (fault 1.2). Every card of
    // a removed import is left out, quote or no quote; a card with no quote
    // (the summary, a next action) counts as made from every import read
    // (final fix 1.2).
    const gone = (eventId: Types.ObjectId) => Boolean(removed?.messages.has(String(eventId)));
    const ownRemoved = Boolean(removed?.imports.has(String(chat.chatImportId)));
    const fromRemoved = ownRemoved || chat.quotes.some((quote) => gone(quote.eventId)) || (chat.quotes.length === 0 && Boolean(removed?.readFromRemoved));
    const proposal = fromRemoved ? this.withoutRemovedWords(chat.proposal) : chat.proposal;
    const beforeRemoved = chat.before !== undefined && chat.before !== null && removed !== undefined && this.holdsRemovedWords(suggestion, removed.accepted);
    return {
      id: String(suggestion._id),
      kind: suggestion.kind,
      status: expired ? AiSuggestionStatus.Expired : suggestion.status,
      proposal,
      ...(chat.before !== undefined && { before: beforeRemoved ? this.beforeWithoutRemovedWords(suggestion.kind, chat.before) : chat.before }),
      ...(beforeRemoved && { beforeRemoved: true }),
      quotes: chat.quotes.map((quote) => ({
        eventId: String(quote.eventId),
        senderRole: quote.senderRole,
        senderLabel: quote.senderLabel,
        at: quote.at,
        text: gone(quote.eventId) || ownRemoved ? REMOVED_MESSAGE : quote.text,
        source: quote.source,
        ...((gone(quote.eventId) || ownRemoved) && { removed: true }),
      })),
      ...(chat.confidence !== undefined && { confidence: chat.confidence }),
      ...(chat.why && { why: fromRemoved ? REMOVED_WORDS : chat.why }),
      ...(suggestion.editedChat && { edited: fromRemoved ? this.withoutRemovedWords(suggestion.editedChat) : suggestion.editedChat }),
      ...(fromRemoved && { fromRemoved: true }),
      ...(suggestion.decidedAt && { decidedAt: suggestion.decidedAt }),
      ...(suggestion.decidedBy && { decidedBy: { id: String(suggestion.decidedBy), name: names.get(String(suggestion.decidedBy)) } }),
      expiresAt: suggestion.expiresAt,
    };
  }

  // The words and figures of a proposal (or an edit) made from removed
  // messages; the kind, the stage, the field and the day stay.
  private withoutRemovedWords<T extends { text?: string; nextAction?: string; lostNote?: string; display?: string; value?: unknown; claimMinor?: number }>(proposal: T): T {
    const kept = { ...proposal };
    if (kept.text !== undefined) kept.text = REMOVED_WORDS;
    if (kept.lostNote !== undefined) kept.lostNote = REMOVED_WORDS;
    if (kept.nextAction !== undefined) kept.nextAction = REMOVED_WORDS;
    if (kept.value !== undefined || kept.display !== undefined) {
      delete kept.value;
      kept.display = REMOVED_WORDS;
    }
    delete kept.claimMinor;
    return kept;
  }

  // A card's Current value holds words or figures a removed import's
  // accepted card (of the same kind, and field) put on the buyer.
  private holdsRemovedWords(suggestion: IAiSuggestion, accepted: Pick<IAiSuggestion, "kind" | "chat" | "editedChat">[]) {
    const chat = suggestion.chat!;
    const same = accepted.filter((row) => row.kind === suggestion.kind && (suggestion.kind !== AiSuggestionKind.BuyerFieldUpdate || row.chat?.proposal.field === chat.proposal.field));
    if (!same.length) return false;
    const leaves = (value: unknown, into: (string | number)[] = []): (string | number)[] => {
      if (typeof value === "string" && value.trim()) into.push(value.trim().toLowerCase());
      else if (typeof value === "number") into.push(value);
      else if (Array.isArray(value)) value.forEach((item) => leaves(item, into));
      else if (value && typeof value === "object" && !(value instanceof Date)) Object.values(value).forEach((item) => leaves(item, into));
      return into;
    };
    // What each accepted card set: its words, the edit's words, and for a
    // list the item it added (the last one).
    const put = same.flatMap((row) => {
      const { proposal } = row.chat!;
      const edit = row.editedChat;
      const value = (v: unknown) => (Array.isArray(v) ? v.slice(-1) : v);
      return leaves([proposal.text, proposal.nextAction, proposal.display, value(proposal.value), edit?.text, edit?.nextAction, value(edit?.value)]);
    });
    const current = leaves(chat.before);
    return current.some((leaf) => put.some((word) => (typeof leaf === "number" ? leaf === word : typeof word === "string" && leaf.includes(word))));
  }

  // The Current value without the removed import's words: a next action's
  // date stays; anything else reads REMOVED_WORDS.
  private beforeWithoutRemovedWords(kind: AiSuggestionKind, before: unknown) {
    if (kind === AiSuggestionKind.NextAction && before && typeof before === "object") return { ...(before as object), nextAction: REMOVED_WORDS };
    return REMOVED_WORDS;
  }

  public async toPublic(chatImport: IChatImport, user: IUser, withLines = false, known?: Map<string, string>, suggestions?: IAiSuggestion[]): Promise<IPublicChatImport> {
    const people = [...this.peopleOf(chatImport), ...(suggestions ?? []).flatMap((suggestion) => (suggestion.decidedBy ? [suggestion.decidedBy] : []))];
    const names = known ?? (await userService.namesByIds(people));
    let removed: IRemovedView | undefined;
    if (suggestions?.length) {
      const found = await this.removedOf(chatImport, suggestions);
      const read = [String(chatImport._id), ...(chatImport.read?.importIds ?? []).map(String)];
      removed = { ...found, readFromRemoved: read.some((id) => found.imports.has(id)) };
    }
    let unreadableLines: { line: number; text?: string }[] = chatImport.unreadableLines.map((line) => ({ line }));
    const fileKept = !chatImport.originalPurgedAt;
    if (withLines && fileKept && unreadableLines.length) {
      const stored = await this.readChat(chatImport.storedFileId);
      if (stored) unreadableLines = stored.unreadable.map((line) => ({ line: line.line, text: line.text }));
    }
    return {
      id: String(chatImport._id),
      buyerId: String(chatImport.buyerId),
      status: chatImport.status,
      source: chatImport.source,
      originalName: chatImport.originalName,
      format: chatImport.format,
      group: chatImport.group,
      senders: chatImport.senders.map((sender, index) => ({ index, label: sender.label, messageCount: sender.messageCount, role: sender.role, suggestedRole: sender.suggestedRole, why: sender.why })),
      counts: chatImport.counts,
      unreadableLines,
      dateOrder: chatImport.dateOrder,
      dateOrderFrom: chatImport.dateOrderFrom,
      dateExample: chatImport.dateExample,
      timezone: chatImport.timezone,
      firstMessageAt: chatImport.firstMessageAt,
      lastMessageAt: chatImport.lastMessageAt,
      progress: chatImport.progress?.total !== undefined ? { done: chatImport.progress.done ?? 0, total: chatImport.progress.total } : undefined,
      working: Boolean(chatImport.job?.state),
      read: chatImport.read ? { fromAt: chatImport.read.fromAt, toAt: chatImport.read.toAt, messages: chatImport.read.messages, of: chatImport.read.of } : undefined,
      readProblem: chatImport.readProblem,
      notice: chatImport.notice,
      createdAt: chatImport.createdAt,
      createdBy: { id: String(chatImport.createdBy), name: names.get(String(chatImport.createdBy)) },
      confirmedAt: chatImport.confirmedAt,
      reviewedAt: chatImport.reviewedAt,
      removedAt: chatImport.removedAt,
      ...(chatImport.removedBy && { removedBy: { id: String(chatImport.removedBy), name: names.get(String(chatImport.removedBy)) } }),
      removeReason: chatImport.removeReason,
      fileKept,
      canRemove: this.canRemove(user, chatImport),
      suggestionsLeftOut: chatImport.suggestionsLeftOut,
      summaryLeftOut: Boolean(chatImport.summaryLeftOut),
      figuresLeftOut: chatImport.figuresLeftOut ?? 0,
      ...(suggestions && { suggestions: suggestions.map((suggestion) => this.publicSuggestion(suggestion, names, removed)) }),
    };
  }

  // ---- the timeline event --------------------------------------------------------

  public async recordImported(chatImport: IChatImport) {
    if (await SystemEvent.exists({ buyerId: chatImport.buyerId, eventType: SystemEventType.ChatImported, relatedEntityId: chatImport._id })) return;
    await SystemEvent.create({
      buyerId: chatImport.buyerId,
      kind: TimelineKind.SystemEvent,
      eventType: SystemEventType.ChatImported,
      occurredAt: new Date(),
      actorType: TimelineActorType.User,
      actorUserId: chatImport.confirmedBy ?? chatImport.createdBy,
      relatedEntity: "ChatImport",
      relatedEntityId: chatImport._id,
      data: {
        chatImportId: String(chatImport._id),
        added: chatImport.counts.added,
        alreadySaved: chatImport.counts.alreadySaved,
        ...(chatImport.firstMessageAt && { from: chatImport.firstMessageAt.toISOString() }),
        ...(chatImport.lastMessageAt && { to: chatImport.lastMessageAt.toISOString() }),
      },
    });
  }

  // ---- removal (13 §4.9, correction 2.1) -----------------------------------------------

  public async remove(user: IUser, id: string, reason: string) {
    const result = await transactionUtil.run(async (session) => {
      const { chatImport, buyer } = await this.findForUser(id, user, session);
      if (chatImport.status === ChatImportStatus.Removed) return { chatImport, buyer, accepted: await this.acceptedFrom(chatImport, session), first: false };
      if (chatImport.status === ChatImportStatus.Saving) throw new AppError(409, "Wait until the messages are saved.");
      if (chatImport.status === ChatImportStatus.Parsed) throw new AppError(409, "Nothing is saved yet. Use Discard this import instead.");
      if (!this.canRemove(user, chatImport)) throw new AppError(403, "Only the person who imported this chat, or an Owner/Admin, can remove it.");
      const now = new Date();
      const removed = await ChatImport.findOneAndUpdate(
        { _id: chatImport._id, status: chatImport.status },
        { $set: { status: ChatImportStatus.Removed, removedAt: now, removedBy: user._id, removeReason: reason.trim(), closedAt: now, originalPurgeAt: now }, $unset: { job: 1 } },
        { returnDocument: "after", session }
      );
      if (!removed) throw new AppError(409, "This import changed while you were removing it. Try again.");
      // Its pending suggestions, and those of any later read that used its messages.
      const readers = await ChatImport.find({ buyerId: buyer._id, "read.importIds": removed._id }).select("aiSuggestionIds").session(session).lean();
      const suggestionIds = [...removed.aiSuggestionIds, ...readers.flatMap((reader) => reader.aiSuggestionIds)];
      if (suggestionIds.length) {
        await AiSuggestion.updateMany({ _id: { $in: suggestionIds }, status: AiSuggestionStatus.Pending }, { $set: { status: AiSuggestionStatus.Expired, decidedAt: now, decidedBy: user._id } }, { session });
      }
      // The kept summary, if this import's messages were read for it.
      const cleared = await Buyer.updateOne({ _id: buyer._id, "aiSummary.chatImportIds": removed._id }, { $unset: { aiSummary: 1 } }, { session });
      // Messages drafted with its words (15 §10). One being drafted now finds
      // its place gone and is thrown away.
      if (buyer.messageDrafts?.length) {
        await Buyer.updateOne({ _id: buyer._id }, { $unset: { messageDrafts: 1 } }, { session, timestamps: false });
        await aiSuggestionService.expireDrafts(buyer._id, user._id, session);
      }
      const data = { chatImportId: String(removed._id), added: removed.counts.added, reason: removed.removeReason, summaryCleared: cleared.modifiedCount === 1 };
      await timelineService.recordSystem([{ buyerId: buyer._id, eventType: SystemEventType.ChatImportRemoved, data, relatedEntity: "ChatImport", relatedEntityId: removed._id }], session);
      await auditEventService.record({ action: AuditAction.ChatImportRemoved, entity: AuditEntity.ChatImport, entityId: removed._id, details: { buyerId: String(buyer._id), ...data } }, session);
      return { chatImport: removed, buyer, accepted: await this.acceptedFrom(removed, session), first: true };
    });
    // After the transaction: the file. If this fails, the sweep does it.
    if (result.first) {
      try {
        await this.purgeFile(result.chatImport.storedFileId);
        await ChatImport.updateOne({ _id: result.chatImport._id }, { $set: { originalPurgedAt: new Date() } });
      } catch (error) {
        Logging.warn(`Chat import ${String(result.chatImport._id)}: file not deleted yet (${(error as Error).message}); the sweep will retry.`);
      }
    }
    return { chatImport: (await ChatImport.findById(result.chatImport._id))!, buyer: result.buyer, accepted: result.accepted };
  }

  // Suggestions from this import a person accepted: not undone, listed to check.
  // Every read of the import counts, a read again included.
  public async acceptedFrom(chatImport: Pick<IChatImport, "_id" | "aiSuggestionIds" | "slotBase">, session?: ClientSession) {
    if (!this.hadSuggestions(chatImport)) return [];
    const rows = await AiSuggestion.find({ "chat.chatImportId": chatImport._id, status: { $in: [AiSuggestionStatus.Accepted, AiSuggestionStatus.Edited] } })
      .select("kind status decidedAt decidedBy chat")
      .session(session ?? null)
      .lean();
    return this.acceptedOf(rows);
  }

  public acceptedOf(rows: Pick<IAiSuggestion, "_id" | "kind" | "status" | "decidedAt" | "decidedBy">[]) {
    return rows
      .filter((row) => row.status === AiSuggestionStatus.Accepted || row.status === AiSuggestionStatus.Edited)
      .map((row) => ({ id: String(row._id), kind: row.kind, status: row.status, decidedAt: row.decidedAt, decidedBy: row.decidedBy ? String(row.decidedBy) : undefined }));
  }
}

export const chatImportService = new ChatImportService();
