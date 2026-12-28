import { Response } from "express";
import { ClientSession, Types } from "mongoose";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { AppError, duplicateAs409 } from "../utils/error";
import { utils } from "../utils";
import { receiptsToTell } from "../issuedReceipt/telling";
import { transactionUtil } from "../utils/transaction";
import { phoneUtil } from "../utils/phone";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { IRecordAuditEventInput } from "../auditEvent/interface";
import { IOrganization } from "../organization/interface";
import { IUser } from "../user/interface";
import { maskSensitive } from "../receipt/privacy";
import { Role, UserStatus } from "../user/enum";
import { userService } from "../user/service";
import { estateService } from "../estate/service";
import { buyerContactService } from "../buyerContact/service";
import { timelineService } from "../timeline/service";
import { CallDirection, CallOutcome, CallSource, SystemEventType, TimelineActorType } from "../timeline/enum";
import { ISystemEventInput } from "../timeline/interface";
import { campaignService } from "../campaign/service";
import { buyerAttributionService } from "../buyerAttribution/service";
import { CapturedVia } from "../buyerAttribution/enum";
import { ATTRIBUTION_PLATFORM } from "../buyerAttribution/constants";
import { buyerService } from "./service";
import { BuyerLocationType, BuyerStage, BuyerSwitch, PreferredChannel } from "./enum";
import { setManualStage } from "./stage";
import { setNextAction } from "./nextAction";
import { applyFollowUp, checkSeen } from "./followUp";
import { buyerOptOutService } from "./optOut";
import {
  IAssignInput,
  IBuyer,
  IBuyerDetailsInput,
  IBuyerCampaignInput,
  IBuyerTimelineQuery,
  ICallLogInput,
  ICreateBuyerInput,
  IListBuyersQuery,
  INextActionInput,
  INoteInput,
  INoteParams,
  IStageInput,
  ISwitchesInput,
  IUndoOptOutInput,
} from "./interface";

const NOT_FOUND = "Buyer not found.";
const PHONE_TAKEN = "A buyer with this phone number already exists.";
const BAD_PHONE = "Please enter a valid phone number.";
const BAD_ASSIGNEE = "Please choose an active member of your team.";
const NOTE_NOT_FOUND = "Note not found.";
const REMINDERS_NEED_SALE = "Payment reminders can be turned on only after the buyer's first sale.";

const REMINDERS_ARE_OFF = "Payment reminders are off for this buyer. Turn them on before you pause them.";

type BuyerDetails = Pick<
  IBuyer,
  "name" | "nameLower" | "phoneE164" | "source" | "locationType" | "countryCode" | "city" | "budgetMinMinor" | "budgetMaxMinor" | "notes"
> & { interests: { estateIds: Types.ObjectId[]; unitTypes: IBuyer["interests"]["unitTypes"]; notes?: string }; preferredChannel: PreferredChannel };

// Fields compared to tell what an edit changed (never their values: the
// audit log holds no personal data).
const DETAIL_FIELDS = ["name", "phoneE164", "source", "locationType", "countryCode", "city", "budgetMinMinor", "budgetMaxMinor", "preferredChannel", "notes"] as const;

const blankToUndefined = (value?: string) => (value && value.trim() ? value.trim() : undefined);
const maskedReason = (value?: string) => blankToUndefined(value && maskSensitive(value, { keepPhones: true }).text);

// The typed details, checked against the organisation: the phone becomes
// E.164 in its country, and a buyer abroad lives in another country.
const toDetails = (input: IBuyerDetailsInput, organization: IOrganization): BuyerDetails => {
  const phoneE164 = phoneUtil.toE164(input.phone, organization.country);
  if (!phoneE164) throw new AppError(400, BAD_PHONE);
  const abroad = input.locationType === BuyerLocationType.Abroad;
  if (abroad && input.countryCode === organization.country) {
    throw new AppError(400, "A buyer who lives abroad lives in another country; choose that country.");
  }
  return {
    name: input.name.trim(),
    nameLower: buyerService.nameKey(input.name),
    phoneE164,
    source: input.source,
    locationType: input.locationType,
    countryCode: abroad ? input.countryCode! : organization.country,
    city: blankToUndefined(input.city),
    budgetMinMinor: input.budgetMinMinor,
    budgetMaxMinor: input.budgetMaxMinor,
    interests: {
      estateIds: (input.interests?.estateIds ?? []).map((id) => new Types.ObjectId(id)),
      unitTypes: input.interests?.unitTypes ?? [],
      notes: blankToUndefined(input.interests?.notes),
    },
    preferredChannel: input.preferredChannel ?? PreferredChannel.WhatsApp,
    notes: blankToUndefined(input.notes),
  };
};

const checkEstates = async (ids: Types.ObjectId[], session?: ClientSession) => {
  if (ids.length && (await estateService.countByIds(ids, session)) !== ids.length) {
    throw new AppError(400, "Please choose estates from your list.");
  }
};

const checkAssignee = async (id: Types.ObjectId | string, session?: ClientSession) => {
  const user = await userService.findById(id, session);
  if (!user || user.status !== UserStatus.Active) throw new AppError(400, BAD_ASSIGNEE);
  return user;
};

// The campaign's rep, when set and still active on the team.
const campaignRep = async (id?: Types.ObjectId) => {
  if (!id) return undefined;
  const rep = await userService.findById(id);
  return rep && rep.status === UserStatus.Active ? rep._id : undefined;
};

const loadBuyer = async (req: CustomRequest, id: string, session?: ClientSession) => {
  const buyer = await buyerService.findForUser(id, req.user!, session);
  if (!buyer) throw new AppError(404, NOT_FOUND);
  return buyer;
};

// Q34: the same phone number stops here and shows who has it.
const phoneTaken = async (user: IUser, existing: Pick<IBuyer, "_id" | "name" | "assignedUserId">) => {
  const canOpen = buyerService.canSee(user, existing);
  const assignedName = existing.assignedUserId ? (await userService.namesByIds([existing.assignedUserId])).get(String(existing.assignedUserId)) : undefined;
  return new AppError(409, PHONE_TAKEN, MessageResponse.DuplicatePhone, {
    existingBuyer: { id: String(existing._id), name: canOpen ? existing.name : undefined, canOpen, assignedTo: assignedName },
  });
};

const audit = (action: AuditAction, buyer: Pick<IBuyer, "_id">, details: Record<string, unknown> = {}): IRecordAuditEventInput => ({
  action,
  entity: AuditEntity.Buyer,
  entityId: buyer._id,
  details,
});

const namesFor = (...ids: (Types.ObjectId | undefined)[]) => userService.namesByIds(ids.filter((id): id is Types.ObjectId => Boolean(id)));

class BuyerController {
  public async list(req: CustomRequest, res: Response) {
    const query = utils.input<IListBuyersQuery>(res, RequestSource.Query);
    // The page, the counts and the team's names are read together.
    const [page, team] = await Promise.all([buyerService.list(req.user!, query, req.organization!.country), userService.listTeam()]);
    const names = new Map(team.map((member) => [String(member._id), `${member.firstName} ${member.lastName}`.trim()]));

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Buyers fetched successfully.",
      data: { buyers: page.buyers.map((buyer) => buyerService.toSummary(buyer, names)), counts: page.counts, nextCursor: page.nextCursor },
    });
  }

  public async create(req: CustomRequest, res: Response) {
    const body: ICreateBuyerInput = req.body;
    const user = req.user!;
    const organization = req.organization!;
    const details = toDetails(body, organization);
    const isOwner = user.role === Role.OwnerAdmin;

    // A sales rep's new buyer is theirs; only an Owner/Admin assigns to others.
    if (!isOwner && body.assignedUserId && body.assignedUserId !== String(user._id)) {
      throw new AppError(403, "Only an Owner/Admin can assign a buyer to someone else.");
    }
    const chosenAssignee = isOwner ? (body.assignedUserId ? new Types.ObjectId(body.assignedUserId) : undefined) : user._id;
    if (body.nextActionAt && !body.nextAction?.trim()) throw new AppError(400, "Please write the next action.");

    // The checks that need no transaction, read side by side.
    const [existing, sameName, , , campaign] = await Promise.all([
      buyerService.findByPhone(details.phoneE164!),
      body.confirmSimilar ? Promise.resolve([]) : buyerService.findSameName(details.nameLower),
      checkEstates(details.interests.estateIds),
      isOwner && chosenAssignee ? checkAssignee(chosenAssignee) : Promise.resolve(null),
      body.campaignId ? campaignService.findById(body.campaignId) : Promise.resolve(null),
    ]);
    if (body.campaignId && !campaign) throw new AppError(400, "Please choose a campaign from your list.");
    // Q33: an Owner/Admin who leaves the assignee empty gives the buyer to
    // the campaign's rep, while that rep is still an active team member.
    const assignedUserId = chosenAssignee ?? (isOwner && campaign ? await campaignRep(campaign.assignedUserId) : undefined);
    if (existing) throw await phoneTaken(user, existing);
    if (sameName.length) {
      throw new AppError(409, "A buyer with the same name already exists. Check it isn't the same person, or add anyway.", MessageResponse.SimilarNames, {
        similarBuyers: sameName.map((other) => ({
          id: String(other._id),
          name: other.name,
          canOpen: buyerService.canSee(user, other),
          phoneHint: other.phoneE164 ? `•••${other.phoneE164.slice(-4)}` : undefined,
        })),
      });
    }

    const now = new Date();
    const stage = body.stage ?? BuyerStage.Enquiry;
    const buyer = await transactionUtil
      .run(async (session) => {
        const created = await buyerService.create(
          {
            ...details,
            interests: details.interests as IBuyer["interests"],
            currency: organization.currency,
            timezone: organization.timezone,
            stage,
            stageChangedAt: now,
            enquiredAt: body.enquiredAt ?? now,
            assignedUserId,
            campaignId: campaign?._id,
            nextAction: blankToUndefined(body.nextAction),
            nextActionAt: body.nextActionAt,
            ...(body.nextActionAt && { nextActionSetAt: now }),
            createdBy: user._id,
          },
          session
        );
        await buyerContactService.addPhone(created._id, details.phoneE164!, details.preferredChannel, session);
        // Chosen by hand from the list: the first touch, with its code.
        if (campaign) {
          await buyerAttributionService.record(
            {
              buyerId: created._id,
              platform: ATTRIBUTION_PLATFORM[campaign.platform],
              capturedVia: body.campaignCapturedVia ?? CapturedVia.Manual,
              campaignId: campaign._id,
              refCode: campaign.refCode,
              touchedAt: created.enquiredAt,
            },
            session
          );
        }
        await timelineService.recordSystem(
          [{ buyerId: created._id, eventType: SystemEventType.BuyerCreated, data: { stage, source: created.source, ...(assignedUserId && { assignedUserId: String(assignedUserId) }), ...(campaign && { campaignId: String(campaign._id), refCode: campaign.refCode }) } }],
          session
        );
        await auditEventService.record(
          audit(AuditAction.BuyerCreated, created, { stage, source: created.source, ...(assignedUserId && { assignedUserId: String(assignedUserId) }) }),
          session
        );
        return created;
      })
      .catch(duplicateAs409(PHONE_TAKEN));

    return utils.customResponse({
      status: 201,
      res,
      message: MessageResponse.Success,
      description: "Buyer added.",
      data: { buyer: buyerService.toPublic(buyer, await namesFor(buyer.assignedUserId, buyer.optedOutBy, buyer.aiSummary?.keptBy)) },
    });
  }

  public async get(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const buyer = await loadBuyer(req, id);
    const [names, toTell] = await Promise.all([namesFor(buyer.assignedUserId, buyer.optedOutBy, buyer.aiSummary?.keptBy), receiptsToTell.forBuyer(buyer._id)]);

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Buyer fetched successfully.",
      data: { buyer: buyerService.toPublic(buyer, names), receiptsToTell: toTell },
    });
  }

  public async timeline(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const query = utils.input<IBuyerTimelineQuery>(res, RequestSource.Query);
    // The access check and the page are read together; the page is dropped
    // unless this person may see the buyer.
    const [buyer, page] = await Promise.all([
      buyerService.findForUser(id, req.user!),
      timelineService.page(new Types.ObjectId(id), query.limit, query.cursor),
    ]);
    if (!buyer) throw new AppError(404, NOT_FOUND);

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Timeline fetched successfully.",
      data: page,
    });
  }

  public async update(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const details = toDetails(req.body as IBuyerDetailsInput, req.organization!);
    await checkEstates(details.interests.estateIds);

    const buyer = await transactionUtil
      .run(async (session) => {
        const existing = await loadBuyer(req, id, session);
        if (details.phoneE164 !== existing.phoneE164) {
          const other = await buyerService.findByPhone(details.phoneE164!, existing._id, session);
          if (other) throw await phoneTaken(req.user!, other);
        }
        const before = Object.fromEntries(DETAIL_FIELDS.map((field) => [field, existing[field]]));
        const beforeInterests = JSON.stringify(existing.interests);
        existing.set({ ...details, interests: details.interests });
        const changed = DETAIL_FIELDS.filter((field) => before[field] !== existing[field]) as string[];
        if (JSON.stringify(existing.interests) !== beforeInterests) changed.push("interests");
        if (changed.length === 0) return existing;

        await existing.save({ session });
        if (changed.includes("phoneE164")) await buyerContactService.changePhone(existing._id, existing.phoneE164!, session);
        if (changed.includes("preferredChannel")) await buyerContactService.setPreferred(existing._id, existing.preferredChannel, session);
        await auditEventService.record(audit(AuditAction.BuyerUpdated, existing, { fields: changed }), session);
        return existing;
      })
      .catch(duplicateAs409(PHONE_TAKEN));

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Buyer saved.",
      data: { buyer: buyerService.toPublic(buyer, await namesFor(buyer.assignedUserId, buyer.optedOutBy, buyer.aiSummary?.keptBy)) },
    });
  }

  // Enquiry to Negotiation and Lost, by hand (Q32); the stage, its timeline
  // event and the audit entry are written together.
  public async setStage(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IStageInput = req.body;

    const buyer = await transactionUtil.run(async (session) => {
      const existing = await loadBuyer(req, id, session);
      await setManualStage(existing, input, session);
      return existing;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Stage changed.",
      data: { buyer: buyerService.toPublic(buyer, await namesFor(buyer.assignedUserId, buyer.optedOutBy, buyer.aiSummary?.keptBy)) },
    });
  }

  // 5d (13 §6.6, correction 2.3): the buyer may be contacted again.
  public async undoOptOut(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { reason }: IUndoOptOutInput = req.body;

    const result = await transactionUtil.run(async (session) => {
      const existing = await loadBuyer(req, id, session);
      return buyerOptOutService.undo(existing, req.user!, reason, session);
    });
    const buyer = result.buyer;

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: result.changed ? "The buyer may be contacted again." : "The buyer was not marked; nothing changed.",
      data: { buyer: buyerService.toPublic(buyer, await namesFor(buyer.assignedUserId, buyer.optedOutBy, buyer.aiSummary?.keptBy)) },
    });
  }

  // Owner/Admin: give the buyer to a team member, or to nobody.
  public async assign(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { assignedUserId }: IAssignInput = req.body;

    const buyer = await transactionUtil.run(async (session) => {
      const existing = await loadBuyer(req, id, session);
      const to = assignedUserId ? (await checkAssignee(assignedUserId, session))._id : undefined;
      const from = existing.assignedUserId;
      if (String(from ?? "") === String(to ?? "")) return existing;

      existing.set({ assignedUserId: to });
      await existing.save({ session });
      const data = { ...(from && { fromUserId: String(from) }), ...(to && { toUserId: String(to) }) };
      await timelineService.recordSystem([{ buyerId: existing._id, eventType: SystemEventType.Assigned, data }], session);
      await auditEventService.record(audit(AuditAction.BuyerAssigned, existing, data), session);
      return existing;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: buyer.assignedUserId ? "Buyer assigned." : "Buyer unassigned.",
      data: { buyer: buyerService.toPublic(buyer, await namesFor(buyer.assignedUserId, buyer.optedOutBy, buyer.aiSummary?.keptBy)) },
    });
  }

  public async setNextAction(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: INextActionInput = req.body;
    const nextAction = blankToUndefined(input.nextAction ?? undefined);
    if (input.nextActionAt && !nextAction) throw new AppError(400, "Please write the next action.");

    const buyer = await transactionUtil.run(async (session) => {
      const existing = await loadBuyer(req, id, session);
      if (input.seen) checkSeen(existing, input.seen);
      await setNextAction(existing, { nextAction, nextActionAt: input.nextActionAt ?? undefined }, session);
      return existing;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: nextAction ? "Next action saved." : "Next action cleared.",
      data: { buyer: buyerService.toPublic(buyer, await namesFor(buyer.assignedUserId, buyer.optedOutBy, buyer.aiSummary?.keptBy)) },
    });
  }

  // The two switches (spec §4), by the assigned rep or an Owner/Admin.
  public async setSwitches(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: ISwitchesInput = req.body;

    const buyer = await transactionUtil.run(async (session) => {
      const existing = await loadBuyer(req, id, session);
      if (input.paymentReminders === true && !existing.hasSale) throw new AppError(409, REMINDERS_NEED_SALE);

      const until = input.paymentRemindersPausedUntil;
      if (until && !(input.paymentReminders ?? existing.paymentReminders)) throw new AppError(409, REMINDERS_ARE_OFF);

      const changes = Object.values(BuyerSwitch).filter((name) => input[name] !== undefined && input[name] !== existing[name]);
      const reason = until ? maskedReason(input.pauseReason) : undefined;
      const paused = until !== undefined && ((existing.paymentRemindersPausedUntil?.getTime() ?? null) !== (until?.getTime() ?? null) || existing.pauseReason !== reason);
      if (changes.length === 0 && !paused) return existing;
      for (const name of changes) existing.set(name, input[name]);
      if (paused) {
        existing.set({ paymentRemindersPausedUntil: until ?? undefined, pauseReason: reason });
        await auditEventService.record(audit(AuditAction.BuyerRemindersPaused, existing, { until: until ? until.toISOString() : null }), session);
      }
      await existing.save({ session });
      if (!changes.length) return existing;

      const events: ISystemEventInput[] = changes.map((name) => ({
        buyerId: existing._id,
        eventType: SystemEventType.SwitchChanged,
        data: { switch: name, on: input[name] },
      }));
      await timelineService.recordSystem(events, session);
      await auditEventService.recordMany(
        changes.map((name) => audit(AuditAction.BuyerSwitchChanged, existing, { switch: name, on: input[name] })),
        session
      );
      return existing;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Saved.",
      data: { buyer: buyerService.toPublic(buyer, await namesFor(buyer.assignedUserId, buyer.optedOutBy, buyer.aiSummary?.keptBy)) },
    });
  }

  // A staff-only note on the timeline (never sent to the buyer).
  public async addNote(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { body }: INoteInput = req.body;

    const note = await transactionUtil.run(async (session) => {
      const existing = await loadBuyer(req, id, session);
      const created = await timelineService.addNote(existing._id, body, req.userId!, session);
      await auditEventService.record(audit(AuditAction.BuyerNoteAdded, existing, { noteId: String(created._id) }), session);
      return created;
    });

    return utils.customResponse({
      status: 201,
      res,
      message: MessageResponse.Success,
      description: "Note added.",
      data: { event: await timelineService.publicOne(note) },
    });
  }

  // Only the note's author hides it (07 §4). The note itself never changes:
  // a "note hidden" event is added and the timeline leaves the note out.
  public async hideNote(req: CustomRequest, res: Response) {
    const { id, noteId } = utils.input<INoteParams>(res, RequestSource.Params);

    await transactionUtil.run(async (session) => {
      const existing = await loadBuyer(req, id, session);
      const note = await timelineService.findNote(noteId, existing._id, session);
      if (!note) throw new AppError(404, NOTE_NOT_FOUND);
      if (String(note.authorUserId) !== String(req.userId)) throw new AppError(403, "Only the person who wrote a note can hide it.");
      if (await timelineService.noteHidden(note._id, session)) throw new AppError(409, "This note is already hidden.");
      await timelineService.recordSystem(
        [{ buyerId: existing._id, eventType: SystemEventType.NoteHidden, relatedEntity: "InternalNote", relatedEntityId: note._id }],
        session
      );
      await auditEventService.record(audit(AuditAction.BuyerNoteHidden, existing, { noteId: String(note._id) }), session);
    });

    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Note hidden.", data: null });
  }

  // A call made or taken outside Estapath, logged by hand (Stage 1). An
  // answered call is contact: it moves "last contact" forward.
  public async logCall(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: ICallLogInput = req.body;

    const { buyer, call } = await transactionUtil.run(async (session) => {
      const existing = await loadBuyer(req, id, session);
      const outbound = input.direction === CallDirection.Outbound;
      const created = await timelineService.addCall(
        {
          buyerId: existing._id,
          actorType: TimelineActorType.User,
          actorUserId: req.userId!,
          occurredAt: input.startedAt,
          direction: input.direction,
          ...(existing.phoneE164 && (outbound ? { toE164: existing.phoneE164 } : { fromE164: existing.phoneE164 })),
          startedAt: input.startedAt,
          durationSeconds: input.durationSeconds,
          outcome: input.outcome,
          source: CallSource.ManualLog,
          notes: blankToUndefined(input.notes),
          purpose: input.purpose,
        },
        session
      );
      const contact = input.outcome === CallOutcome.Answered && (!existing.lastContactAt || existing.lastContactAt < input.startedAt);
      if (contact) {
        existing.set({ lastContactAt: input.startedAt, nextActionMoves: 0 });
        await existing.save({ session });
      }
      if (input.followUp) await applyFollowUp(existing, input.followUp, { now: new Date(), timeZone: req.organization!.timezone, afterContact: true }, session);
      await auditEventService.record(
        audit(AuditAction.BuyerCallLogged, existing, { callId: String(created._id), direction: input.direction, outcome: input.outcome }),
        session
      );
      return { buyer: existing, call: created };
    });

    return utils.customResponse({
      status: 201,
      res,
      message: MessageResponse.Success,
      description: "Call logged.",
      data: {
        event: await timelineService.publicOne(call),
        buyer: buyerService.toPublic(buyer, await namesFor(buyer.assignedUserId, buyer.optedOutBy, buyer.aiSummary?.keptBy)),
      },
    });
  }

  // A campaign found in a message the buyer sent (their "[ref TK-07]"), or
  // chosen. The first one becomes the buyer's campaign; each is a touch in
  // their attribution, on the timeline and in the audit log.
  public async linkCampaign(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IBuyerCampaignInput = req.body;

    const buyer = await transactionUtil.run(async (session) => {
      // One at a time: operations in a transaction share its session.
      const existing = await loadBuyer(req, id, session);
      const campaign = await campaignService.findById(input.campaignId, session);
      if (!campaign) throw new AppError(400, "Please choose a campaign from your list.");
      if (existing.campaignId && String(existing.campaignId) === String(campaign._id)) return existing;

      await buyerAttributionService.record(
        { buyerId: existing._id, platform: ATTRIBUTION_PLATFORM[campaign.platform], capturedVia: input.capturedVia, campaignId: campaign._id, refCode: campaign.refCode },
        session
      );
      if (!existing.campaignId) {
        existing.set({ campaignId: campaign._id });
        await existing.save({ session });
      }
      const data = { campaignId: String(campaign._id), refCode: campaign.refCode, capturedVia: input.capturedVia };
      await timelineService.recordSystem(
        [{ buyerId: existing._id, eventType: SystemEventType.CampaignDetected, data: { ...data, campaignName: campaign.name }, relatedEntity: "Campaign", relatedEntityId: campaign._id }],
        session
      );
      await auditEventService.record(audit(AuditAction.BuyerCampaignDetected, existing, data), session);
      return existing;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Campaign linked.",
      data: { buyer: buyerService.toPublic(buyer, await namesFor(buyer.assignedUserId, buyer.optedOutBy, buyer.aiSummary?.keptBy)) },
    });
  }

  // Owner/Admin: soft delete (Q35); the buyer's numbers become free.
  public async remove(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);

    await transactionUtil.run(async (session) => {
      const existing = await loadBuyer(req, id, session);
      if (existing.hasSale) throw new AppError(409, "A buyer with a sale can't be removed.");
      await existing.softDelete(req.userId!, session);
      await buyerContactService.detach(existing._id, session);
      await auditEventService.record(audit(AuditAction.BuyerDeleted, existing), session);
    });

    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Buyer removed.", data: null });
  }
}

export const buyerController = new BuyerController();
