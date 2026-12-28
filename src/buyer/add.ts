import { ClientSession } from "mongoose";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { ATTRIBUTION_PLATFORM } from "../buyerAttribution/constants";
import { CapturedVia } from "../buyerAttribution/enum";
import { buyerAttributionService } from "../buyerAttribution/service";
import { buyerContactService } from "../buyerContact/service";
import { ICampaign } from "../campaign/interface";
import { SystemEventType } from "../timeline/enum";
import { timelineService } from "../timeline/service";
import { IBuyer } from "./interface";
import { buyerService } from "./service";

// A new buyer with everything that belongs to one: the way to reach them, the
// advert that brought them, the first line of their timeline and the activity
// log. In the caller's transaction: the Add buyer page and a group day's gate
// (17 §B2) both come here.
export const addBuyer = async (fields: Partial<IBuyer>, session: ClientSession, from?: { campaign: ICampaign; capturedVia: CapturedVia } | null) => {
  const created = await buyerService.create({ ...fields, campaignId: from?.campaign._id }, session);
  await buyerContactService.addPhone(created._id, created.phoneE164!, created.preferredChannel, session);
  // Chosen by hand from the list: the first touch, with its code.
  if (from) {
    const { campaign, capturedVia } = from;
    await buyerAttributionService.record({ buyerId: created._id, platform: ATTRIBUTION_PLATFORM[campaign.platform], capturedVia, campaignId: campaign._id, refCode: campaign.refCode, touchedAt: created.enquiredAt }, session);
  }
  const data = { stage: created.stage, source: created.source, ...(created.assignedUserId && { assignedUserId: String(created.assignedUserId) }) };
  await timelineService.recordSystem([{ buyerId: created._id, eventType: SystemEventType.BuyerCreated, data: { ...data, ...(from && { campaignId: String(from.campaign._id), refCode: from.campaign.refCode }) } }], session);
  await auditEventService.record({ action: AuditAction.BuyerCreated, entity: AuditEntity.Buyer, entityId: created._id, details: data }, session);
  return created;
};
