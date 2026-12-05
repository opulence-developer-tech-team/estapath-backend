import { ClientSession, Types } from "mongoose";
import { Estate } from "../estate/entity";
import { Unit } from "../unit/entity";
import { Buyer } from "../buyer/entity";
import { BuyerLocationType, BuyerStage, PreferredChannel } from "../buyer/enum";
import { buyerService } from "../buyer/service";
import { buyerContactService } from "../buyerContact/service";
import { buyerAttributionService } from "../buyerAttribution/service";
import { ATTRIBUTION_PLATFORM } from "../buyerAttribution/constants";
import { CapturedVia } from "../buyerAttribution/enum";
import { Campaign } from "../campaign/entity";
import { CampaignStatus, DestinationChannel } from "../campaign/enum";
import { campaignService } from "../campaign/service";
import { trackedLinkService } from "../trackedLink/service";
import { TrackedLinkStatus } from "../trackedLink/enum";
import { inspectionService } from "../inspection/service";
import { InspectionStatus } from "../inspection/enum";
import { timelineService } from "../timeline/service";
import { CallDirection, CallOutcome, CallSource, SystemEventType, TimelineActorType } from "../timeline/enum";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { IOrganization } from "../organization/interface";
import { ISystemEventInput } from "../timeline/interface";
import { IUser } from "../user/interface";
import { ActorType } from "../utils/enum";
import { phoneUtil } from "../utils/phone";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import Logging from "../utils/loggin";
import { ISeedBuyer, ISeedCampaign } from "./interface";
import { SEED_BUYERS, SEED_CAMPAIGNS } from "./seedPipeline.data";

const DAY_MS = 24 * 60 * 60 * 1000;
const NAIRA = 100;
// The demo organisation's sales line, the campaigns' WhatsApp destination.
const SALES_LINE = "+2348031002000";

// Midnight today in the organisation's time zone, as a UTC time, plus days
// and hours (local). Good for zones without daylight saving, such as Lagos.
const localTime = (timezone: string, days: number, hour: number) => {
  const now = new Date();
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((part) => [part.type, part.value])
  );
  const utcHour = now.getUTCHours();
  const offsetHours = (Number(parts.hour) - utcHour + 24) % 24;
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + days, hour - offsetHours));
};

// Run as the person who did it, so the timeline and audit log name them.
export const asUser = <T>(organizationId: Types.ObjectId, user: IUser, fn: () => Promise<T>) =>
  requestContext.runInOrganization(organizationId, fn, { actorType: ActorType.User, actorId: user._id });

const seedCampaign = async (seed: ISeedCampaign, organization: IOrganization, owner: IUser, session: ClientSession) => {
  const estate = seed.estateName ? await Estate.findOne({ name: seed.estateName }).session(session) : null;
  const campaign = await campaignService.create(
    {
      name: seed.name,
      platform: seed.platform,
      refCode: seed.refCode,
      destinationChannel: DestinationChannel.WhatsApp,
      destinationPhoneE164: SALES_LINE,
      prefilledMessage: seed.prefilledMessage,
      leadCaptureMethod: seed.leadCaptureMethod,
      estateId: estate?._id,
      currency: organization.currency,
      status: CampaignStatus.Active,
      createdBy: owner._id,
    },
    session
  );
  const link = await trackedLinkService.create(
    { campaignId: campaign._id, slug: trackedLinkService.randomSlug(), label: seed.linkLabel, status: TrackedLinkStatus.Active, createdBy: owner._id },
    session
  );
  await auditEventService.recordMany(
    [
      { action: AuditAction.CampaignCreated, entity: AuditEntity.Campaign, entityId: campaign._id, details: { name: campaign.name, refCode: campaign.refCode } },
      {
        action: AuditAction.TrackedLinkCreated,
        entity: AuditEntity.TrackedLink,
        entityId: link._id,
        details: { label: link.label, slug: link.slug, campaignId: String(campaign._id), campaignName: campaign.name },
      },
    ],
    session
  );
};

// One buyer with their history: created at the enquiry, moved to their
// stage, with the note, call and inspection the seed gives them.
export const seedBuyer = async (seed: ISeedBuyer, organization: IOrganization, actor: IUser, assignee: IUser | undefined, session: ClientSession) => {
  const { timezone } = organization;
  const phoneE164 = phoneUtil.toE164(seed.phone, organization.country)!;
  const enquiredAt = new Date(localTime(timezone, -seed.enquiredDaysAgo, 9).getTime() + seed.name.length * 60_000);
  const stageChangedAt = new Date(Math.min(Date.now(), enquiredAt.getTime() + Math.max(1, seed.enquiredDaysAgo / 2) * DAY_MS));
  const campaign = seed.refCode ? await Campaign.findOne({ refCode: seed.refCode }).session(session) : null;
  const callAt = seed.answeredCallDaysAgo !== undefined ? localTime(timezone, -seed.answeredCallDaysAgo, 11) : undefined;

  const buyer = await buyerService.create(
    {
      name: seed.name,
      nameLower: buyerService.nameKey(seed.name),
      phoneE164,
      source: seed.source,
      locationType: seed.abroadIn ? BuyerLocationType.Abroad : BuyerLocationType.InCountry,
      countryCode: seed.abroadIn ?? organization.country,
      city: seed.city,
      budgetMinMinor: seed.budgetNaira && seed.budgetNaira[0] * NAIRA,
      budgetMaxMinor: seed.budgetNaira && seed.budgetNaira[1] * NAIRA,
      interests: { estateIds: [], unitTypes: [], notes: seed.interestNotes },
      preferredChannel: PreferredChannel.WhatsApp,
      currency: organization.currency,
      timezone,
      stage: seed.stage,
      stageChangedAt: seed.stage === BuyerStage.Enquiry ? enquiredAt : stageChangedAt,
      lostReason: seed.lostReason,
      enquiredAt,
      assignedUserId: assignee?._id,
      campaignId: campaign?._id,
      nextAction: seed.nextAction,
      nextActionAt: seed.nextActionInDays !== undefined ? localTime(timezone, seed.nextActionInDays, 10) : undefined,
      lastContactAt: callAt,
      createdBy: actor._id,
    },
    session
  );
  await buyerContactService.addPhone(buyer._id, phoneE164, PreferredChannel.WhatsApp, session);
  if (campaign) {
    await buyerAttributionService.record(
      { buyerId: buyer._id, platform: ATTRIBUTION_PLATFORM[campaign.platform], capturedVia: CapturedVia.Manual, campaignId: campaign._id, refCode: campaign.refCode, touchedAt: enquiredAt },
      session
    );
  }

  const events: ISystemEventInput[] = [
    {
      buyerId: buyer._id,
      eventType: SystemEventType.BuyerCreated,
      occurredAt: enquiredAt,
      data: { stage: BuyerStage.Enquiry, source: seed.source, ...(assignee && { assignedUserId: String(assignee._id) }), ...(campaign && { campaignId: String(campaign._id), refCode: campaign.refCode }) },
    },
  ];

  const inspection = seed.inspection;
  if (inspection) {
    const estate = await Estate.findOne({ name: inspection.estateName }).session(session);
    const unit = inspection.unitLabel && estate ? await Unit.findOne({ estateId: estate._id, label: inspection.unitLabel }).session(session) : null;
    const scheduledAt = localTime(timezone, inspection.inDays, inspection.inDays % 2 === 0 ? 10 : 14);
    const bookedAt = new Date(Math.min(scheduledAt.getTime() - DAY_MS, Date.now() - DAY_MS / 2));
    const finished = inspection.status !== InspectionStatus.Scheduled;
    const created = await inspectionService.create(
      {
        buyerId: buyer._id,
        estateId: estate!._id,
        unitId: unit?._id,
        type: inspection.type,
        scheduledAt,
        timezone,
        status: inspection.status,
        statusChangedAt: finished ? new Date(scheduledAt.getTime() + 2 * 60 * 60 * 1000) : bookedAt,
        outcome:
          inspection.status === InspectionStatus.Completed
            ? { interestLevel: inspection.interestLevel, objections: inspection.objections ?? [], notes: inspection.outcomeNotes, unitIdsOfInterest: unit ? [unit._id] : [] }
            : undefined,
        handledByUserId: assignee?._id ?? actor._id,
        createdBy: actor._id,
      },
      session
    );
    const related = { relatedEntity: "Inspection", relatedEntityId: created._id };
    events.push({
      buyerId: buyer._id,
      eventType: SystemEventType.InspectionScheduled,
      occurredAt: bookedAt,
      data: { inspectionId: String(created._id), type: inspection.type, scheduledAt: scheduledAt.toISOString(), estateName: estate!.name },
      ...related,
    });
    if (finished) {
      events.push({
        buyerId: buyer._id,
        eventType: SystemEventType.InspectionStatusChanged,
        occurredAt: created.statusChangedAt,
        data: { inspectionId: String(created._id), status: inspection.status, ...(inspection.interestLevel && { interestLevel: inspection.interestLevel }) },
        ...related,
      });
    }
  }

  if (seed.stage !== BuyerStage.Enquiry) {
    events.push({
      buyerId: buyer._id,
      eventType: SystemEventType.StageChanged,
      occurredAt: stageChangedAt,
      data: { from: BuyerStage.Enquiry, to: seed.stage, ...(seed.lostReason && { lostReason: seed.lostReason }) },
    });
  }
  await timelineService.recordSystem(events, session);

  if (seed.note) await timelineService.addNote(buyer._id, seed.note, (assignee ?? actor)._id, session);
  if (callAt) {
    const caller = assignee ?? actor;
    await timelineService.addCall(
      {
        buyerId: buyer._id,
        actorType: TimelineActorType.User,
        actorUserId: caller._id,
        occurredAt: callAt,
        direction: CallDirection.Outbound,
        toE164: phoneE164,
        startedAt: callAt,
        durationSeconds: 240,
        outcome: CallOutcome.Answered,
        source: CallSource.ManualLog,
        notes: "Introduced the estate and the payment plans.",
      },
      session
    );
  }
  await auditEventService.record(
    {
      action: AuditAction.BuyerCreated,
      entity: AuditEntity.Buyer,
      entityId: buyer._id,
      details: { stage: seed.stage, source: seed.source, ...(assignee && { assignedUserId: String(assignee._id) }) },
    },
    session
  );
};

// Phase 3 for the first organisation: campaigns with a link each, then 20
// buyers across the stages. Idempotent: a campaign whose code exists and a
// buyer whose number exists are skipped, so it also tops up a database.
export const seedPipeline = async (organization: IOrganization, team: IUser[], ownerEmail: string) => {
  const owner = team.find((user) => user.email === ownerEmail);
  if (!owner) return;
  const byEmail = new Map(team.map((user) => [user.email, user]));

  let campaigns = 0;
  for (const seed of SEED_CAMPAIGNS) {
    const exists = await asUser(organization._id, owner, () => campaignService.refCodeTaken(seed.refCode));
    if (exists) continue;
    await asUser(organization._id, owner, () => transactionUtil.run((session) => seedCampaign(seed, organization, owner, session)));
    campaigns++;
  }

  let buyers = 0;
  for (const seed of SEED_BUYERS) {
    const phoneE164 = phoneUtil.toE164(seed.phone, organization.country)!;
    const exists = await asUser(organization._id, owner, async () => Boolean(await Buyer.exists({ phoneE164 })));
    if (exists) continue;
    const assignee = seed.assignee ? byEmail.get(seed.assignee) : undefined;
    const actor = assignee ?? owner;
    await asUser(organization._id, actor, () => transactionUtil.run((session) => seedBuyer(seed, organization, actor, assignee, session)));
    buyers++;
  }
  if (campaigns || buyers) Logging.info(`Seed: added ${campaigns} campaigns and ${buyers} buyers to ${organization.name}`);
};
