import { ClientSession, Types } from "mongoose";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { contactGate } from "../buyer/contactGate";
import { applyFollowUp } from "../buyer/followUp";
import { FollowUpChoice } from "../buyer/enum";
import { IBuyer, IOpenMessage } from "../buyer/interface";
import { buyerService } from "../buyer/service";
import { dailyListService } from "../dailyList/service";
import { AiSuggestionStatus } from "../aiSuggestion/enum";
import { aiSuggestionService } from "../aiSuggestion/service";
import { buyerStatementService } from "../buyerStatement/service";
import { inspectionDayMessageService } from "../inspectionDay/messages";
import { issuedReceiptService } from "../issuedReceipt/service";
import { IOrganization } from "../organization/interface";
import { maskSensitive } from "../receipt/privacy";
import { DayPurpose, DeliveryStatus, DraftSource, MessageChannel, MessageDirection, PaperPurpose, SystemEventType, TimelineActorType } from "../timeline/enum";
import { IContactState, SentPurpose } from "../timeline/interface";
import { timelineService } from "../timeline/service";
import { Role } from "../user/enum";
import { IUser } from "../user/interface";
import { AppError, isDuplicateKeyError } from "../utils/error";
import { transactionUtil } from "../utils/transaction";
import { MESSAGE_LIMITS } from "./constants";
import { MessageAnswer } from "./enum";
import { IAnswerInput, IOpenedInput } from "./interface";

const NOT_FOUND = "Buyer not found.";
const JUST_MARKED = "This buyer has just been marked not to be contacted. Please don't send it.";
const NO_LINK = "This buyer's number can't take messages.";
const FORGOTTEN = "Estapath no longer has this message. Open the buyer and log it as a call or a note.";
const NOT_ASKED = "This buyer asked not to be contacted. Tick \"The buyer asked me for this\" if they did.";
const DAY_MS = 86_400_000;

const PAPERS = Object.values(PaperPurpose) as SentPurpose[];
const isPaper = (purpose: SentPurpose): purpose is PaperPurpose => PAPERS.includes(purpose);
const DAY_PURPOSES = Object.values(DayPurpose) as SentPurpose[];
const isDay = (purpose: SentPurpose): purpose is DayPurpose => DAY_PURPOSES.includes(purpose);

// Bank and identity numbers are never kept, even ones the person chose to
// send (15 §6.8).
const masked = (text: string) => maskSensitive(text, { keepPhones: true }).text;

const stateOf = (buyer: IBuyer): IContactState => ({
  lastContactAt: buyer.lastContactAt,
  nextAction: buyer.nextAction,
  nextActionAt: buyer.nextActionAt,
  nextActionSetAt: buyer.nextActionSetAt,
  nextActionMoves: buyer.nextActionMoves,
});
const sameTime = (a?: Date | null, b?: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/**
 * Messages a person sends from their own phone (15 §7.3, §8). Nothing is
 * recorded as sent because a link was opened: only a "Yes" is. No route here
 * reads or writes a payment, a sale's money or a stage.
 */
class BuyerMessageService {
  private async load(id: string, user: IUser, session: ClientSession) {
    const buyer = await buyerService.findForUser(id, user, session);
    if (!buyer) throw new AppError(404, NOT_FOUND);
    return buyer;
  }

  private isMine(open: IOpenMessage, user: IUser) {
    return String(open.userId) === String(user._id);
  }

  /** The link was opened: keep the question, so it is asked after the phone closes the app. */
  public async opened(user: IUser, organization: IOrganization, buyerId: string, input: IOpenedInput) {
    const { purpose } = input;
    // Worked out before the transaction: it only reads.
    if (purpose === PaperPurpose.BuyerStatement) await buyerStatementService.checkBeforeSending(user, organization, buyerId, input.statementId!);
    const about = isPaper(purpose) || isDay(purpose) ? {} : await dailyListService.about(user, organization, buyerId, purpose);
    await transactionUtil.run(async (session) => {
      const buyer = await this.load(buyerId, user, session);
      // The validator lets only a paper of ours say that the buyer asked.
      if (buyer.optedOut && !input.buyerAsked) throw new AppError(409, isPaper(purpose) ? NOT_ASKED : JUST_MARKED);
      const linked = input.channel === MessageChannel.WhatsApp || input.channel === MessageChannel.Sms;
      if (linked && !contactGate(buyer, { buyerAsked: input.buyerAsked }).canMessage) throw new AppError(409, NO_LINK);
      // The answer got here first: nothing left to ask.
      if (await timelineService.findMessage({ buyerId: buyer._id, sendKey: input.key }, session)) return;
      if (input.issuedReceiptId && isPaper(purpose)) await issuedReceiptService.forMessage(buyer._id, purpose, input.issuedReceiptId, true, session);
      if (isDay(purpose)) await inspectionDayMessageService.forMessage(purpose, input, true, session);

      const now = new Date();
      const others = (buyer.openMessages ?? [])
        .filter((open) => !this.isMine(open, user) && open.openedAt.getTime() > now.getTime() - MESSAGE_LIMITS.questionDays * DAY_MS)
        .sort((a, b) => b.openedAt.getTime() - a.openedAt.getTime())
        .slice(0, MESSAGE_LIMITS.openMessages - 1);
      const mine: IOpenMessage = { ...input, words: masked(input.words), userId: user._id, openedAt: now, ...about, buyerAsked: (buyer.optedOut && input.buyerAsked) || undefined };
      buyer.set({ openMessages: [mine, ...others] });
      // Opening a link isn't a change to the buyer: their place in the list of
      // buyers (recently changed first) stays.
      await buyer.save({ session, timestamps: false });
    });
  }

  private async log(user: IUser, organization: IOrganization, buyerId: string, input: IAnswerInput) {
    return transactionUtil.run(async (session) => {
      const buyer = await this.load(buyerId, user, session);
      // Two taps, or two devices: one record.
      const logged = await timelineService.findMessage({ buyerId: buyer._id, sendKey: input.key }, session);
      if (logged) return { eventId: String(logged._id) };

      const open = buyer.openMessages?.find((row) => this.isMine(row, user) && row.key === input.key);
      const rest = buyer.openMessages?.filter((row) => row !== open);
      const keep = rest?.length ? rest : undefined;
      if (input.answer === MessageAnswer.NotSent) {
        if (open) {
          buyer.set({ openMessages: keep });
          await buyer.save({ session, timestamps: false });
        }
        return {};
      }

      const typed = input.message;
      const message =
        open ??
        (typed && {
          ...typed,
          words: masked(typed.words),
          ...(isPaper(typed.purpose) ? { buyerAsked: (buyer.optedOut && typed.buyerAsked) || undefined } : isDay(typed.purpose) ? {} : await dailyListService.about(user, organization, buyerId, typed.purpose, typed.openedAt)),
        });
      if (!message) throw new AppError(409, FORGOTTEN);
      const isStatement = message.purpose === PaperPurpose.BuyerStatement;
      const receipt = isPaper(message.purpose) && !isStatement ? await issuedReceiptService.forMessage(buyer._id, message.purpose, String(message.issuedReceiptId), false, session) : null;
      const statement = isStatement ? await buyerStatementService.forMessage(buyer._id, String(message.statementId), session) : null;
      const paper = receipt ?? statement;
      const day = isDay(message.purpose) ? await inspectionDayMessageService.forMessage(message.purpose, message, false, session) : null;
      // A paper asks for nothing, and the group day keeps its own lists, so
      // these leave the next follow-up as it is.
      if ((paper || day) && input.followUp!.choice !== FollowUpChoice.Keep) throw new AppError(400, `A ${statement ? "statement" : receipt ? "receipt" : "message about a group day"} doesn't change the next follow-up.`);
      const hadOptedOut = buyer.optedOut && (!buyer.optedOutAt || buyer.optedOutAt <= message.openedAt);
      if (paper && hadOptedOut && !message.buyerAsked) throw new AppError(409, NOT_ASKED);

      const now = new Date();
      // Never later than now, whatever the phone's clock says.
      const occurredAt = message.openedAt > now ? now : message.openedAt;
      const before = stateOf(buyer);
      const latest = !buyer.lastContactAt || buyer.lastContactAt < occurredAt;
      buyer.set({ ...(open && { openMessages: keep }), ...(latest && { lastContactAt: occurredAt }), nextActionMoves: 0 });
      await buyer.save({ session });
      await applyFollowUp(buyer, input.followUp!, { now, timeZone: organization.timezone, afterContact: true }, session);

      const event = await timelineService.addMessage(
        {
          buyerId: buyer._id,
          actorType: TimelineActorType.User,
          actorUserId: user._id,
          authorUserId: user._id,
          occurredAt,
          direction: MessageDirection.Outbound,
          channel: message.channel,
          body: message.words,
          deliveryStatus: DeliveryStatus.LoggedByRep,
          purpose: message.purpose,
          saleId: message.saleId,
          instalmentIds: message.instalmentIds?.length ? message.instalmentIds : undefined,
          inspectionId: message.inspectionId,
          issuedReceiptId: receipt?._id,
          inspectionDayId: day?._id ?? (message.inspectionDayId as Types.ObjectId | undefined),
          dayVersion: day?.dayVersion ?? message.dayVersion,
          statementOn: statement?.asOf,
          buyerAsked: message.buyerAsked,
          draftSource: message.source,
          edited: message.edited,
          sendKey: input.key,
          before,
          after: stateOf(buyer),
        },
        session
      );
      if (message.draftId) {
        const asDrafted = message.source === DraftSource.Ai;
        const status = !asDrafted ? AiSuggestionStatus.Rejected : message.edited ? AiSuggestionStatus.Edited : AiSuggestionStatus.Accepted;
        await aiSuggestionService.decideDraft({ id: message.draftId, buyerId: buyer._id, status, decidedBy: user._id }, session);
      }
      const details = { messageId: String(event._id), channel: message.channel, purpose: message.purpose };
      await auditEventService.record(
        statement
          ? { action: AuditAction.StatementShared, entity: AuditEntity.Buyer, entityId: buyer._id, details: { ...details, statementId: String(statement._id), asOf: statement.asOf, ...(message.buyerAsked && { buyerAsked: true }) } }
          : receipt
          ? {
              action: message.purpose === PaperPurpose.ReceiptNotValid ? AuditAction.IssuedReceiptTold : AuditAction.IssuedReceiptShared,
              entity: AuditEntity.IssuedReceipt,
              entityId: receipt._id,
              details: { ...details, paymentId: String(receipt.paymentId), buyerId: String(buyer._id), number: receipt.number, ...(message.buyerAsked && { buyerAsked: true }) },
            }
          : { action: AuditAction.BuyerMessageLogged, entity: AuditEntity.Buyer, entityId: buyer._id, details: { ...details, ...(message.inspectionDayId && { groupDayId: String(message.inspectionDayId) }) } },
        session
      );
      return { eventId: String(event._id) };
    });
  }

  /** "Did you send it?": Yes, or Not sent (15 §8.1). */
  public async answer(user: IUser, organization: IOrganization, buyerId: string, input: IAnswerInput): Promise<{ eventId?: string }> {
    try {
      return await this.log(user, organization, buyerId, input);
    } catch (error) {
      // The same "Yes" at the same moment from another device: it is there now.
      if (!isDuplicateKeyError(error)) throw error;
      return this.log(user, organization, buyerId, input);
    }
  }

  /**
   * "I didn't send this": the message stays and is marked (15 §8.3). The last
   * contact and the follow-up go back only if nothing has changed them since.
   */
  public async markNotSent(user: IUser, buyerId: string, eventId: string) {
    return transactionUtil.run(async (session) => {
      const buyer = await this.load(buyerId, user, session);
      const message = await timelineService.findMessage({ _id: eventId, buyerId: buyer._id }, session);
      if (!message) throw new AppError(404, "Message not found.");
      if (user.role !== Role.OwnerAdmin && String(message.authorUserId) !== String(user._id)) throw new AppError(403, "Only the person who logged this message, or an Owner/Admin, can correct it.");
      if (await timelineService.findCorrection(message._id, session)) return { restored: false };

      const { before, after } = message;
      const contactBack = sameTime(buyer.lastContactAt, after.lastContactAt) && !sameTime(before.lastContactAt, after.lastContactAt);
      const followUpMoved = (before.nextAction ?? null) !== (after.nextAction ?? null) || !sameTime(before.nextActionAt, after.nextActionAt);
      const followUpBack = (buyer.nextAction ?? null) === (after.nextAction ?? null) && sameTime(buyer.nextActionAt, after.nextActionAt) && sameTime(buyer.nextActionSetAt, after.nextActionSetAt);
      if (contactBack) buyer.set({ lastContactAt: await timelineService.lastContactWithout(buyer._id, message, session) });
      if (followUpBack) buyer.set({ nextAction: before.nextAction, nextActionAt: before.nextActionAt, nextActionSetAt: before.nextActionSetAt, nextActionMoves: before.nextActionMoves });
      await buyer.save({ session });

      await timelineService.recordSystem([{ buyerId: buyer._id, eventType: SystemEventType.MessageMarkedNotSent, relatedEntity: "ConversationMessage", relatedEntityId: message._id }], session);
      const restored = contactBack || (followUpBack && followUpMoved);
      await auditEventService.record({ action: AuditAction.BuyerMessageCorrected, entity: AuditEntity.Buyer, entityId: buyer._id, details: { messageId: String(message._id), restored } }, session);
      return { restored };
    });
  }
}

export const buyerMessageService = new BuyerMessageService();
