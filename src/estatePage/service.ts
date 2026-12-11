import crypto from "crypto";
import { publicHouse } from "../unit/house";
import { ClientSession, Types } from "mongoose";
import { EstatePageVisit, EstateShare } from "./entity";
import { IEstatePageView, IEstatePageVisit, IEstateShare, IPageAttribution, IPageSourceRow, IPageStats, IPageVisitInput } from "./interface";
import { PageVisitKind, PageVisitSource } from "./enum";
import { PAGE_SLUG_ALPHABET, PAGE_SLUG_NAME_MAX, PAGE_SLUG_TAIL, SHARE_CODE_ALPHABET, SHARE_CODE_LENGTH } from "./constants";
import { Estate } from "../estate/entity";
import { EstateStatus } from "../estate/enum";
import { IEstate } from "../estate/interface";
import { Unit } from "../unit/entity";
import { UnitStatus, UnitType } from "../unit/enum";
import { PropertyInfoVersion } from "../propertyInfo/entity";
import { PropertyInfoStatus } from "../propertyInfo/enum";
import { IPropertyInfoVersion } from "../propertyInfo/interface";
import { EstatePhoto } from "../estatePhoto/entity";
import { IEstatePhoto } from "../estatePhoto/interface";
import { TrackedLink } from "../trackedLink/entity";
import { ITrackedLink } from "../trackedLink/interface";
import { Campaign } from "../campaign/entity";
import { ICampaign } from "../campaign/interface";
import { User } from "../user/entity";
import { organizationService } from "../organization/service";
import { OrganizationStatus } from "../organization/enum";
import { IOrganization } from "../organization/interface";
import { marketConfig } from "../config/market";
import { UnscopedReason } from "../utils/enum";
import { requestContext } from "../utils/requestContext";

const random = (alphabet: string, length: number) => Array.from({ length }, () => alphabet[crypto.randomInt(alphabet.length)]).join("");

export interface IPublishedPage {
  estate: IEstate;
  organization: IOrganization;
  approved: IPropertyInfoVersion;
}

/**
 * The public estate page (Part 1, 10 December). A page is shown only while
 * the estate is published, active and not deleted, its organisation is
 * active, and it has an approved property information version. Anything
 * else is "not available", the same answer whatever the reason, so the
 * page never tells whether an estate exists.
 */
class EstatePageService {
  // "Palm Grove, Lekki!" → "palm-grove-lekki-k7q2m".
  public newSlug(name: string) {
    const base = name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, PAGE_SLUG_NAME_MAX)
      .replace(/-+$/, "");
    return `${base || "estate"}-${random(PAGE_SLUG_ALPHABET, PAGE_SLUG_TAIL)}`;
  }

  public newShareCode() {
    return random(SHARE_CODE_ALPHABET, SHARE_CODE_LENGTH);
  }

  // Found by its address alone (unscoped), then read in its organisation.
  public async published(slug: string): Promise<IPublishedPage | null> {
    const estate = await Estate.findOne({ "page.slug": slug, "page.published": true, status: EstateStatus.Active })
      .setOptions({ unscoped: UnscopedReason.EstatePage })
      .lean<IEstate>();
    if (!estate) return null;
    const organization = await organizationService.findById(estate.organizationId);
    if (!organization || organization.status !== OrganizationStatus.Active) return null;
    const approved = await requestContext.runInOrganization(estate.organizationId, async () =>
      PropertyInfoVersion.findOne({ estateId: estate._id, status: PropertyInfoStatus.Approved }).sort({ version: -1 }).lean<IPropertyInfoVersion>()
    );
    if (!approved) return null;
    return { estate, organization, approved };
  }

  // Available units by type and size, counted live (no prices: those are the approved ones).
  private async availableUnits(estate: IEstate) {
    const rows: { _id: { type: UnitType; value: number; unit: string }; count: number }[] = await Unit.aggregate([
      { $match: { organizationId: estate.organizationId, estateId: estate._id, status: UnitStatus.Available, isDeleted: { $ne: true } } },
      { $group: { _id: { type: "$type", value: "$size.value", unit: "$size.unit" }, count: { $sum: 1 } } },
      { $sort: { "_id.type": 1, "_id.value": 1 } },
    ]);
    return rows.map((row) => ({ unitType: row._id.type, size: row._id.value ? `${row._id.value} ${row._id.unit}` : undefined, count: row.count }));
  }

  // Runs in the estate's organisation.
  public async view({ estate, organization, approved }: IPublishedPage): Promise<IEstatePageView> {
    const content = approved.content;
    const photoIds = (content.photos ?? []).map((photo) => photo.photoId);
    const [photos, availableUnits] = await Promise.all([
      EstatePhoto.find({ _id: { $in: photoIds }, estateId: estate._id }).select("width height preview").lean<Pick<IEstatePhoto, "_id" | "width" | "height" | "preview">[]>(),
      this.availableUnits(estate),
    ]);
    const sizes = new Map(photos.map((photo) => [String(photo._id), photo]));
    const labels = new Map((marketConfig.get(organization.country)?.titleDocuments ?? []).map((document) => [document.code, document.label]));
    const now = Date.now();

    return {
      slug: estate.page!.slug!,
      name: estate.name,
      location: {
        region: estate.location?.region,
        city: estate.location?.city,
        area: estate.location?.area,
        address: estate.location?.address,
        mapUrl: estate.location?.mapUrl,
      },
      description: estate.description,
      directions: content.locationDescription,
      photos: (content.photos ?? []).flatMap((line) => {
        const size = sizes.get(String(line.photoId));
        return size ? [{ id: String(line.photoId), caption: line.caption, kind: line.kind, width: size.width, height: size.height, preview: size.preview }] : [];
      }),
      videos: (content.videos ?? []).map(({ url, title, host }) => ({ url, title, host })),
      availableUnits,
      prices: content.prices.map(({ unitType, sizeLabel, house, priceMinor, currency, note }) => ({ unitType, sizeLabel, house: publicHouse(house), priceMinor, currency, note })),
      paymentPlans: content.paymentPlans.map((plan) => plan.summary),
      included: content.included ?? [],
      extraFees: (content.extraFees ?? []).map(({ name, amountMinor, currency, whenPaid, note }) => ({ name, amountMinor, currency, whenPaid, note })),
      noExtraFees: Boolean(content.noExtraFees),
      titleDocuments: content.titleDocuments.map(({ type, status, note }) => ({ label: labels.get(type) ?? type, status, note })),
      infrastructure: content.infrastructure.map(({ item, status, note }) => ({ item, status, note })),
      inspection: {
        days: content.inspection?.days ?? [],
        times: content.inspection?.times,
        meetingPoint: content.inspection?.meetingPoint,
        videoAvailable: Boolean(content.inspection?.videoAvailable),
      },
      offers: content.approvedOffers
        .filter((offer) => !offer.validUntil || new Date(offer.validUntil).getTime() >= now)
        .map(({ description, validUntil }) => ({ description, validUntil })),
      faqs: content.faqs.filter((faq) => faq.answer?.trim()).map(({ question, answer }) => ({ question, answer })),
      company: { name: organization.name },
      locale: organization.locale,
      hasWhatsApp: Boolean(organization.settings?.salesPhoneE164),
      searchEngines: Boolean(estate.page?.searchEngines),
      version: approved.version,
      approvedAt: approved.approvedAt!,
    };
  }

  // A photo the page may show: listed in the approved version. Runs in the
  // estate's organisation.
  public async pagePhoto(page: IPublishedPage, photoId: string) {
    if (!(page.approved.content.photos ?? []).some((line) => String(line.photoId) === photoId)) return null;
    return EstatePhoto.findOne({ _id: photoId, estateId: page.estate._id }).lean<IEstatePhoto>();
  }

  /**
   * What brought a visit: a campaign's short link (?l=) or a share from the
   * app (?s=), each only when it belongs to the estate's organisation; a
   * share only when it linked this estate. Anything else counts as direct.
   * Runs in the estate's organisation.
   */
  public async attribution(estate: IEstate, input: IPageVisitInput): Promise<IPageAttribution> {
    if (input.l) {
      const link = await TrackedLink.findOne({ slug: input.l }).lean<ITrackedLink>();
      const campaign = link ? await Campaign.findOne({ _id: link.campaignId }).setOptions({ withDeleted: true }).lean<ICampaign>() : null;
      if (link && campaign) return { campaignId: campaign._id, trackedLinkId: link._id, refCode: campaign.refCode };
    }
    if (input.s) {
      const share = await EstateShare.findOne({ code: input.s, estateIds: estate._id }).lean<IEstateShare>();
      if (share) return { shareId: share._id, sharedBy: share.sharedBy };
    }
    return {};
  }

  // Runs in the estate's organisation.
  public async record(input: Pick<IEstatePageVisit, "estateId" | "kind" | "visitedAt"> & Partial<Pick<IEstatePageVisit, "campaignId" | "trackedLinkId" | "shareId" | "sharedBy" | "ipHash" | "userAgentHash">>) {
    const [visit] = await EstatePageVisit.create([input]);
    return visit;
  }

  public async createShare(input: { code: string; estateIds: Types.ObjectId[]; sharedBy: Types.ObjectId }, session?: ClientSession) {
    const [share] = await EstateShare.create([input], { session });
    return share;
  }

  // Views and WhatsApp taps of the last N days, by campaign, by who shared, and direct.
  public async stats(estateId: Types.ObjectId, days: number): Promise<IPageStats> {
    const organizationId = requestContext.getOrganizationId()!;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const rows: { _id: { kind: PageVisitKind; campaignId?: Types.ObjectId; sharedBy?: Types.ObjectId }; count: number }[] = await EstatePageVisit.aggregate([
      { $match: { organizationId, estateId, visitedAt: { $gte: since } } },
      { $group: { _id: { kind: "$kind", campaignId: "$campaignId", sharedBy: "$sharedBy" }, count: { $sum: 1 } } },
    ]);
    const campaignIds = [...new Set(rows.flatMap((row) => (row._id.campaignId ? [String(row._id.campaignId)] : [])))];
    const userIds = [...new Set(rows.flatMap((row) => (row._id.sharedBy ? [String(row._id.sharedBy)] : [])))];
    const [campaigns, users] = await Promise.all([
      campaignIds.length ? Campaign.find({ _id: { $in: campaignIds } }).setOptions({ withDeleted: true }).select("name refCode").lean<Pick<ICampaign, "_id" | "name" | "refCode">[]>() : [],
      userIds.length ? User.find({ _id: { $in: userIds } }).setOptions({ withDeleted: true }).select("firstName lastName").lean<{ _id: Types.ObjectId; firstName: string; lastName: string }[]>() : [],
    ]);
    const campaignLabel = new Map(campaigns.map((campaign) => [String(campaign._id), `${campaign.name} (${campaign.refCode})`]));
    const userLabel = new Map(users.map((user) => [String(user._id), `${user.firstName} ${user.lastName}`.trim()]));

    const bySource = new Map<string, IPageSourceRow>();
    for (const row of rows) {
      const { campaignId, sharedBy, kind } = row._id;
      const [key, source, label] = campaignId
        ? [`c:${campaignId}`, PageVisitSource.Campaign, campaignLabel.get(String(campaignId)) ?? "Campaign"]
        : sharedBy
          ? [`s:${sharedBy}`, PageVisitSource.Share, userLabel.get(String(sharedBy)) ?? "Team member"]
          : ["direct", PageVisitSource.Direct, "Direct"];
      const entry = bySource.get(key) ?? { source, label, views: 0, enquiries: 0 };
      if (kind === PageVisitKind.View) entry.views += row.count;
      else entry.enquiries += row.count;
      bySource.set(key, entry);
    }
    const list = [...bySource.values()].sort((a, b) => b.views + b.enquiries - (a.views + a.enquiries) || a.label.localeCompare(b.label));
    return {
      days,
      views: list.reduce((sum, row) => sum + row.views, 0),
      enquiries: list.reduce((sum, row) => sum + row.enquiries, 0),
      bySource: list,
    };
  }
}

export const estatePageService = new EstatePageService();
