import crypto from "crypto";
import { ClientSession, Types } from "mongoose";
import { LinkClick, TrackedLink } from "./entity";
import { ILinkClick, IPublicTrackedLink, ITrackedLink, IUtm } from "./interface";
import { SLUG_ALPHABET, SLUG_LENGTH, UTM_KEYS } from "./constants";
import config from "../config";
import { UnscopedReason } from "../utils/enum";
import { Campaign } from "../campaign/entity";
import { ICampaign } from "../campaign/interface";

// The public address of a slug: SHORT_LINK_URL/<slug>.
export const shortUrl = (slug: string) => `${config.app.shortLinkUrl.replace(/\/$/, "")}/${slug}`;

class TrackedLinkService {
  public randomSlug() {
    return Array.from({ length: SLUG_LENGTH }, () => SLUG_ALPHABET[crypto.randomInt(SLUG_ALPHABET.length)]).join("");
  }

  // Scoped: the caller's organisation (tenant plugin).
  public async create(input: Partial<ITrackedLink>, session: ClientSession) {
    const [link] = await TrackedLink.create([input], { session });
    return link;
  }

  public async countForCampaign(campaignId: Types.ObjectId, session?: ClientSession) {
    return TrackedLink.countDocuments({ campaignId }).session(session ?? null);
  }

  public async listForCampaign(campaignId: Types.ObjectId) {
    return TrackedLink.find({ campaignId }).sort({ createdAt: -1 }).lean<ITrackedLink[]>();
  }

  public async findForCampaign(id: Types.ObjectId | string, campaignId: Types.ObjectId, session?: ClientSession) {
    return TrackedLink.findOne({ _id: id, campaignId }).session(session ?? null);
  }

  public async clicksByLink(linkIds: Types.ObjectId[]) {
    if (linkIds.length === 0) return new Map<string, number>();
    const rows = await LinkClick.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { trackedLinkId: { $in: linkIds } } },
      { $group: { _id: "$trackedLinkId", count: { $sum: 1 } } },
    ]);
    return new Map(rows.map((row) => [String(row._id), row.count]));
  }

  // The short link's own lookups run before any organisation is known: by
  // the slug, then the campaign of that link's organisation (07 §1a).
  public async findBySlugForRedirect(slug: string) {
    const link = await TrackedLink.findOne({ slug }).setOptions({ unscoped: UnscopedReason.TrackedLinkRedirect }).lean<ITrackedLink>();
    if (!link) return null;
    const campaign = await Campaign.findOne({ _id: link.campaignId, organizationId: link.organizationId })
      .setOptions({ unscoped: UnscopedReason.TrackedLinkRedirect, withDeleted: true })
      .lean<ICampaign>();
    return campaign ? { link, campaign } : null;
  }

  // Runs inside the link's organisation.
  public async recordClick(input: Partial<ILinkClick>) {
    const [click] = await LinkClick.create([input]);
    return click;
  }

  // utm_* from the address win over the link's own; values are trimmed and cut.
  public utmFrom(query: Record<string, unknown>, defaults?: IUtm): IUtm | undefined {
    const utm: IUtm = {};
    for (const key of UTM_KEYS) {
      const value = query[`utm_${key}`];
      const typed = typeof value === "string" ? value.trim().slice(0, 100) : undefined;
      const chosen = typed || defaults?.[key];
      if (chosen) utm[key] = chosen;
    }
    return Object.keys(utm).length ? utm : undefined;
  }

  public toPublic(link: ITrackedLink, clicks = 0): IPublicTrackedLink {
    return {
      id: String(link._id),
      campaignId: String(link.campaignId),
      slug: link.slug,
      url: shortUrl(link.slug),
      label: link.label,
      adId: link.adId,
      utmDefaults: link.utmDefaults,
      status: link.status,
      clicks,
      createdAt: link.createdAt,
    };
  }
}

export const trackedLinkService = new TrackedLinkService();
