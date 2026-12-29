import { ClientSession, Types } from "mongoose";
import { Campaign } from "./entity";
import { CampaignPlatform, CampaignStatus, DestinationChannel } from "./enum";
import { ICampaign, ICampaignStats, IListCampaignsQuery, IPublicCampaign } from "./interface";
import { REF_CODE_PREFIX, prefillWithRef } from "./constants";
import { CASE_INSENSITIVE } from "../utils/collation";
import { LinkClick, TrackedLink } from "../trackedLink/entity";
import { Buyer } from "../buyer/entity";

const EMPTY_STATS: ICampaignStats = { links: 0, clicks: 0, buyers: 0 };

// Every query here runs in the request's organisation (tenant plugin).
class CampaignService {
  // The next free code for the platform: TK-01, TK-02 … Removed campaigns
  // count, so a code is never given out twice.
  public async nextRefCode(platform: CampaignPlatform, session?: ClientSession) {
    const prefix = REF_CODE_PREFIX[platform];
    const pattern = new RegExp(`^${prefix}-(\\d{1,9})$`, "i");
    const codes = await Campaign.find({ refCode: { $regex: pattern } })
      .select("refCode")
      .setOptions({ withDeleted: true })
      .session(session ?? null)
      .lean<{ refCode: string }[]>();
    const highest = codes.reduce((max, { refCode }) => Math.max(max, Number(pattern.exec(refCode)?.[1] ?? 0)), 0);
    return `${prefix}-${String(highest + 1).padStart(2, "0")}`;
  }

  public async create(input: Partial<ICampaign>, session: ClientSession) {
    const [campaign] = await Campaign.create([input], { session });
    return campaign;
  }

  // The same code in any letter case, removed campaigns included.
  public async refCodeTaken(refCode: string, session?: ClientSession) {
    return Boolean(await Campaign.exists({ refCode }).collation(CASE_INSENSITIVE).setOptions({ withDeleted: true }).session(session ?? null));
  }

  public async findByRefCode(refCode: string, session?: ClientSession) {
    return Campaign.findOne({ refCode }).collation(CASE_INSENSITIVE).session(session ?? null).lean<ICampaign>();
  }

  // Campaigns (not removed) with any of these codes, in any letter case.
  public async findByRefCodes(codes: string[]) {
    if (codes.length === 0) return [];
    return Campaign.find({ refCode: { $in: codes } }).collation(CASE_INSENSITIVE).lean<ICampaign[]>();
  }

  public async findById(id: Types.ObjectId | string, session?: ClientSession) {
    return Campaign.findById(id).session(session ?? null);
  }

  public async list(query: IListCampaignsQuery) {
    return Campaign.find(query.status ? { status: query.status } : {}).sort({ status: 1, createdAt: -1 }).lean<ICampaign[]>();
  }

  // Links, clicks and buyers per campaign, counted side by side.
  public async stats(campaignIds: Types.ObjectId[]): Promise<Map<string, ICampaignStats>> {
    const result = new Map<string, ICampaignStats>();
    if (campaignIds.length === 0) return result;
    const byCampaign = [{ $group: { _id: "$campaignId", count: { $sum: 1 } } }];
    const [links, clicks, buyers] = await Promise.all([
      TrackedLink.aggregate<{ _id: Types.ObjectId; count: number }>([{ $match: { campaignId: { $in: campaignIds } } }, ...byCampaign]),
      LinkClick.aggregate<{ _id: Types.ObjectId; count: number }>([{ $match: { campaignId: { $in: campaignIds } } }, ...byCampaign]),
      Buyer.aggregate<{ _id: Types.ObjectId; count: number }>([{ $match: { campaignId: { $in: campaignIds }, isDeleted: false } }, ...byCampaign]).option({ withRemoved: true } as object),
    ]);
    const add = (rows: { _id: Types.ObjectId; count: number }[], key: keyof ICampaignStats) => {
      for (const row of rows) {
        const id = String(row._id);
        result.set(id, { ...(result.get(id) ?? EMPTY_STATS), [key]: row.count });
      }
    };
    add(links, "links");
    add(clicks, "clicks");
    add(buyers, "buyers");
    return result;
  }

  public toPublic(campaign: ICampaign, stats: ICampaignStats = EMPTY_STATS): IPublicCampaign {
    return {
      id: String(campaign._id),
      name: campaign.name,
      platform: campaign.platform,
      refCode: campaign.refCode,
      destinationChannel: campaign.destinationChannel,
      destinationPhoneE164: campaign.destinationPhoneE164,
      destinationPageId: campaign.destinationPageId,
      destinationUrl: campaign.destinationUrl,
      prefilledMessage: campaign.prefilledMessage,
      whatsappMessage: campaign.destinationChannel === DestinationChannel.WhatsApp ? prefillWithRef(campaign.prefilledMessage, campaign.refCode) : undefined,
      leadCaptureMethod: campaign.leadCaptureMethod,
      estateId: campaign.estateId ? String(campaign.estateId) : undefined,
      assignedUserId: campaign.assignedUserId ? String(campaign.assignedUserId) : undefined,
      adSpendMinor: campaign.adSpendMinor,
      currency: campaign.currency,
      startDate: campaign.startDate,
      endDate: campaign.endDate,
      status: campaign.status,
      stats,
      createdAt: campaign.createdAt,
    };
  }

  public isLive(campaign: Pick<ICampaign, "status" | "isDeleted">) {
    return campaign.status === CampaignStatus.Active && !campaign.isDeleted;
  }
}

export const campaignService = new CampaignService();
