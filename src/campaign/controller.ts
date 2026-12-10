import { Response } from "express";
import { ClientSession, Types } from "mongoose";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { AppError, duplicateAs409 } from "../utils/error";
import { utils } from "../utils";
import { transactionUtil } from "../utils/transaction";
import { phoneUtil } from "../utils/phone";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { IOrganization } from "../organization/interface";
import { UserStatus } from "../user/enum";
import { userService } from "../user/service";
import { estateService } from "../estate/service";
import { campaignService } from "./service";
import { CampaignStatus, DestinationChannel } from "./enum";
import { ICampaign, ICampaignInput, ICampaignStatusInput, IDetectInput, IListCampaignsQuery, IRefCodeMatch } from "./interface";
import { refCodesIn } from "./constants";

const NOT_FOUND = "Campaign not found.";
const CODE_TAKEN = "This reference code is already used by another campaign.";
// Generated codes are retried when two campaigns are added at once.
const GENERATE_ATTEMPTS = 5;

const blank = (value?: string | null) => (value && value.trim() ? value.trim() : undefined);

// The typed fields, checked against the organisation: the WhatsApp number
// becomes E.164 (default: the company's sales number, Q43), and only the
// destination the channel uses is kept.
const toFields = async (input: ICampaignInput, organization: IOrganization, session?: ClientSession): Promise<Partial<ICampaign>> => {
  const channel = input.destinationChannel;
  let destinationPhoneE164: string | undefined;
  if (channel === DestinationChannel.WhatsApp) {
    const typed = blank(input.destinationPhone);
    destinationPhoneE164 = typed ? (phoneUtil.toE164(typed, organization.country) ?? undefined) : organization.settings?.salesPhoneE164;
    if (typed && !destinationPhoneE164) throw new AppError(400, "Please enter a valid phone number.");
    if (!destinationPhoneE164) throw new AppError(400, "Please enter the WhatsApp number buyers should message.");
  }
  const pageChannel = channel === DestinationChannel.Messenger || channel === DestinationChannel.Instagram;
  if (pageChannel && !blank(input.destinationPageId)) {
    throw new AppError(400, channel === DestinationChannel.Messenger ? "Please enter the Facebook page." : "Please enter the Instagram account.");
  }
  if (channel === DestinationChannel.ExternalLink && !blank(input.destinationUrl)) throw new AppError(400, "Please enter the web address.");
  if (channel === DestinationChannel.EstatePage && !input.estateId) throw new AppError(400, "Please choose the estate whose page the link opens.");
  if (input.startDate && input.endDate && input.endDate < input.startDate) throw new AppError(400, "The end date is before the start date.");

  const estateId = input.estateId ? new Types.ObjectId(input.estateId) : undefined;
  const assignedUserId = input.assignedUserId ? new Types.ObjectId(input.assignedUserId) : undefined;
  const [estates, assignee] = await Promise.all([
    estateId ? estateService.countByIds([estateId], session) : Promise.resolve(0),
    assignedUserId ? userService.findById(assignedUserId, session) : Promise.resolve(null),
  ]);
  if (estateId && estates !== 1) throw new AppError(400, "Please choose an estate from your list.");
  if (assignedUserId && (!assignee || assignee.status !== UserStatus.Active)) throw new AppError(400, "Please choose an active member of your team.");

  return {
    name: input.name.trim(),
    platform: input.platform,
    destinationChannel: channel,
    destinationPhoneE164,
    destinationPageId: pageChannel ? blank(input.destinationPageId)?.replace(/^@/, "") : undefined,
    destinationUrl: channel === DestinationChannel.ExternalLink ? blank(input.destinationUrl) : undefined,
    prefilledMessage: channel === DestinationChannel.WhatsApp ? blank(input.prefilledMessage) : undefined,
    leadCaptureMethod: input.leadCaptureMethod,
    estateId,
    assignedUserId,
    adSpendMinor: input.adSpendMinor ?? undefined,
    startDate: input.startDate ?? undefined,
    endDate: input.endDate ?? undefined,
  };
};

const audit = (action: AuditAction, campaign: Pick<ICampaign, "_id" | "name" | "refCode">, details: Record<string, unknown> = {}) => ({
  action,
  entity: AuditEntity.Campaign,
  entityId: campaign._id,
  details: { name: campaign.name, refCode: campaign.refCode, ...details },
});

const loadCampaign = async (id: string, session?: ClientSession) => {
  const campaign = await campaignService.findById(id, session);
  if (!campaign) throw new AppError(404, NOT_FOUND);
  return campaign;
};

const respond = async (res: Response, status: number, description: string, campaign: ICampaign) => {
  const stats = await campaignService.stats([campaign._id]);
  return utils.customResponse({
    status,
    res,
    message: MessageResponse.Success,
    description,
    data: { campaign: campaignService.toPublic(campaign, stats.get(String(campaign._id))) },
  });
};

class CampaignController {
  // Everyone signed in reads campaigns (a rep picks one for a new buyer).
  public async list(req: CustomRequest, res: Response) {
    const query = utils.input<IListCampaignsQuery>(res, RequestSource.Query);
    const campaigns = await campaignService.list(query);
    const stats = await campaignService.stats(campaigns.map((campaign) => campaign._id));
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Campaigns fetched successfully.",
      data: { campaigns: campaigns.map((campaign) => campaignService.toPublic(campaign, stats.get(String(campaign._id)))) },
    });
  }

  // A message a rep pasted or is logging: the campaigns whose codes it
  // mentions ("[ref TK-07]"), in the order written. Nothing is stored.
  public async detect(req: CustomRequest, res: Response) {
    const { text }: IDetectInput = req.body;
    const codes = refCodesIn(text);
    const campaigns = await campaignService.findByRefCodes(codes);
    const byCode = new Map(campaigns.map((campaign) => [campaign.refCode.toUpperCase(), campaign]));
    const matches: IRefCodeMatch[] = codes
      .filter((code) => byCode.has(code))
      .map((code) => ({ code, campaign: campaignService.toPublic(byCode.get(code)!) }));
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Message checked.", data: { matches } });
  }

  public async get(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    return respond(res, 200, "Campaign fetched successfully.", await loadCampaign(id));
  }

  // Owner/Admin. A typed code must be free; otherwise the next one for the
  // platform is made, and made again if another campaign took it meanwhile.
  public async create(req: CustomRequest, res: Response) {
    const input: ICampaignInput = req.body;
    const organization = req.organization!;
    const fields = await toFields(input, organization);
    const typedCode = blank(input.refCode);
    if (typedCode && (await campaignService.refCodeTaken(typedCode))) throw new AppError(409, CODE_TAKEN);

    for (let attempt = 1; ; attempt++) {
      try {
        const campaign = await transactionUtil.run(async (session) => {
          const refCode = typedCode ?? (await campaignService.nextRefCode(input.platform, session));
          const created = await campaignService.create({ ...fields, refCode, currency: organization.currency, createdBy: req.userId! }, session);
          await auditEventService.record(audit(AuditAction.CampaignCreated, created), session);
          return created;
        });
        return respond(res, 201, "Campaign added.", campaign);
      } catch (error) {
        const duplicate = (error as { code?: number })?.code === 11000;
        if (!duplicate || typedCode || attempt >= GENERATE_ATTEMPTS) return duplicateAs409(CODE_TAKEN)(error);
      }
    }
  }

  public async update(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const fields = await toFields(req.body as ICampaignInput, req.organization!);

    const campaign = await transactionUtil.run(async (session) => {
      const existing = await loadCampaign(id, session);
      // Fields left out of the edit are cleared (the form sends them all).
      existing.set({ ...fields });
      for (const key of ["destinationPhoneE164", "destinationPageId", "destinationUrl", "prefilledMessage", "estateId", "assignedUserId", "adSpendMinor", "startDate", "endDate"] as const) {
        if (fields[key] === undefined) existing.set(key, undefined);
      }
      const changed = existing.modifiedPaths();
      if (changed.length === 0) return existing;
      await existing.save({ session });
      await auditEventService.record(audit(AuditAction.CampaignUpdated, existing, { fields: changed }), session);
      return existing;
    });

    return respond(res, 200, "Campaign saved.", campaign);
  }

  // Active, paused or ended: only an active campaign's links redirect.
  public async setStatus(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { status }: ICampaignStatusInput = req.body;

    const campaign = await transactionUtil.run(async (session) => {
      const existing = await loadCampaign(id, session);
      if (existing.status === status) return existing;
      // Ended is for good: printed links and QR codes stay "no longer active".
      if (existing.status === CampaignStatus.Ended) throw new AppError(400, "An ended campaign can't be started again.");
      const from = existing.status;
      existing.set({ status });
      await existing.save({ session });
      await auditEventService.record(audit(AuditAction.CampaignStatusChanged, existing, { from, to: status }), session);
      return existing;
    });

    return respond(res, 200, "Campaign saved.", campaign);
  }

  // Soft delete: the code stays taken; its links stop redirecting.
  public async remove(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    await transactionUtil.run(async (session) => {
      const existing = await loadCampaign(id, session);
      await existing.softDelete(req.userId!, session);
      await auditEventService.record(audit(AuditAction.CampaignDeleted, existing), session);
    });
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Campaign removed.", data: null });
  }
}

export const campaignController = new CampaignController();
