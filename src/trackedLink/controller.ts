import { Request, Response } from "express";
import QRCode from "qrcode";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { AppError } from "../utils/error";
import { utils } from "../utils";
import { transactionUtil } from "../utils/transaction";
import { authUtil } from "../utils/auth";
import Logging from "../utils/loggin";
import { requestContext } from "../utils/requestContext";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { organizationService } from "../organization/service";
import { OrganizationStatus } from "../organization/enum";
import { campaignService } from "../campaign/service";
import { DestinationChannel } from "../campaign/enum";
import { ICampaign } from "../campaign/interface";
import { prefillWithRef } from "../campaign/constants";
import { phoneUtil } from "../utils/phone";
import { UnscopedReason } from "../utils/enum";
import { Estate } from "../estate/entity";
import { EstateStatus } from "../estate/enum";
import { IEstate } from "../estate/interface";
import { estatePageUrl } from "../estate/service";
import { shortUrl, trackedLinkService } from "./service";
import { TrackedLinkStatus } from "./enum";
import { LINK_GONE_HTML, LINK_LIMITS } from "./constants";
import { ICampaignLinkParams, IRedirectParams, ITrackedLink, ITrackedLinkInput, ITrackedLinkStatusInput } from "./interface";

const CAMPAIGN_NOT_FOUND = "Campaign not found.";
const LINK_NOT_FOUND = "Link not found.";
// Generated slugs are retried on the rare clash.
const SLUG_ATTEMPTS = 5;

// Where a click goes: the channel's official link format; WhatsApp opens
// with the campaign's message and its reference code (spec §2b).
export const destinationFor = (campaign: ICampaign): string | null => {
  switch (campaign.destinationChannel) {
    case DestinationChannel.WhatsApp:
      return campaign.destinationPhoneE164
        ? `https://wa.me/${phoneUtil.digits(campaign.destinationPhoneE164)}?text=${encodeURIComponent(prefillWithRef(campaign.prefilledMessage, campaign.refCode))}`
        : null;
    case DestinationChannel.Messenger:
      return campaign.destinationPageId ? `https://m.me/${encodeURIComponent(campaign.destinationPageId)}?ref=${encodeURIComponent(campaign.refCode)}` : null;
    case DestinationChannel.Instagram:
      return campaign.destinationPageId ? `https://ig.me/m/${encodeURIComponent(campaign.destinationPageId)}` : null;
    case DestinationChannel.ExternalLink:
      return campaign.destinationUrl?.startsWith("https://") ? campaign.destinationUrl : null;
    default:
      return null;
  }
};

// An estate page campaign: its estate's published page, with the link's
// slug so the page's visits and WhatsApp taps count for the campaign.
const estatePageDestination = async (link: ITrackedLink, campaign: ICampaign) => {
  if (!campaign.estateId) return null;
  const estate = await Estate.findOne({ _id: campaign.estateId, organizationId: link.organizationId, status: EstateStatus.Active, "page.published": true })
    .setOptions({ unscoped: UnscopedReason.TrackedLinkRedirect })
    .lean<IEstate>();
  return estate?.page?.slug ? `${estatePageUrl(estate.page.slug)}?l=${link.slug}` : null;
};

const notActive = (res: Response, status: number) => res.status(status).type("html").set("Cache-Control", "no-store").send(LINK_GONE_HTML);

const loadCampaign = async (id: string) => {
  const campaign = await campaignService.findById(id);
  if (!campaign) throw new AppError(404, CAMPAIGN_NOT_FOUND);
  return campaign;
};

const audit = (action: AuditAction, link: Pick<ITrackedLink, "_id" | "label" | "slug" | "campaignId">, campaign: Pick<ICampaign, "name">, details = {}) => ({
  action,
  entity: AuditEntity.TrackedLink,
  entityId: link._id,
  details: { label: link.label, slug: link.slug, campaignId: String(link.campaignId), campaignName: campaign.name, ...details },
});

class TrackedLinkController {
  public async list(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const campaign = await loadCampaign(id);
    const links = await trackedLinkService.listForCampaign(campaign._id);
    const clicks = await trackedLinkService.clicksByLink(links.map((link) => link._id));
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Links fetched successfully.",
      data: { links: links.map((link) => trackedLinkService.toPublic(link, clicks.get(String(link._id)))) },
    });
  }

  public async create(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: ITrackedLinkInput = req.body;
    const utm = trackedLinkService.utmFrom(Object.fromEntries(Object.entries(input.utm ?? {}).map(([key, value]) => [`utm_${key}`, value])));

    for (let attempt = 1; ; attempt++) {
      try {
        const link = await transactionUtil.run(async (session) => {
          const campaign = await campaignService.findById(id, session);
          if (!campaign) throw new AppError(404, CAMPAIGN_NOT_FOUND);
          if ((await trackedLinkService.countForCampaign(campaign._id, session)) >= LINK_LIMITS.linksPerCampaign) {
            throw new AppError(409, `A campaign can have at most ${LINK_LIMITS.linksPerCampaign} links.`);
          }
          const created = await trackedLinkService.create(
            {
              campaignId: campaign._id,
              slug: trackedLinkService.randomSlug(),
              label: input.label.trim(),
              adId: input.adId?.trim() || undefined,
              utmDefaults: utm,
              createdBy: req.userId!,
            },
            session
          );
          await auditEventService.record(audit(AuditAction.TrackedLinkCreated, created, campaign), session);
          return created;
        });
        return utils.customResponse({
          status: 201,
          res,
          message: MessageResponse.Success,
          description: "Link added.",
          data: { link: trackedLinkService.toPublic(link) },
        });
      } catch (error) {
        if ((error as { code?: number })?.code !== 11000 || attempt >= SLUG_ATTEMPTS) throw error;
      }
    }
  }

  public async setStatus(req: CustomRequest, res: Response) {
    const { id, linkId } = utils.input<ICampaignLinkParams>(res, RequestSource.Params);
    const { status }: ITrackedLinkStatusInput = req.body;

    const link = await transactionUtil.run(async (session) => {
      const campaign = await campaignService.findById(id, session);
      if (!campaign) throw new AppError(404, CAMPAIGN_NOT_FOUND);
      const existing = await trackedLinkService.findForCampaign(linkId, campaign._id, session);
      if (!existing) throw new AppError(404, LINK_NOT_FOUND);
      if (existing.status === status) return existing;
      existing.set({ status });
      await existing.save({ session });
      await auditEventService.record(audit(AuditAction.TrackedLinkStatusChanged, existing, campaign, { to: status }), session);
      return existing;
    });

    const clicks = await trackedLinkService.clicksByLink([link._id]);
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: status === TrackedLinkStatus.Active ? "Link turned on." : "Link turned off.",
      data: { link: trackedLinkService.toPublic(link, clicks.get(String(link._id))) },
    });
  }

  // Made on request until file storage arrives (07 §4: qrFileId, Phase 4).
  public async qr(req: CustomRequest, res: Response) {
    const { id, linkId } = utils.input<ICampaignLinkParams>(res, RequestSource.Params);
    const campaign = await loadCampaign(id);
    const link = await trackedLinkService.findForCampaign(linkId, campaign._id);
    if (!link) throw new AppError(404, LINK_NOT_FOUND);
    const svg = await QRCode.toString(shortUrl(link.slug), { type: "svg", errorCorrectionLevel: "M", margin: 2, color: { dark: "#13201b", light: "#ffffff" } });
    res
      .status(200)
      .type("image/svg+xml")
      .set("Cache-Control", "private, max-age=300")
      .set("Content-Disposition", `inline; filename="qr-${campaign.refCode}-${link.slug}.svg"`)
      .send(svg);
  }

  // GET <short host>/<slug>, public. The click is written first (IP and
  // browser as keyed hashes only), then the buyer goes to the campaign's
  // destination. Unknown, switched-off or ended links show a plain page.
  public async redirect(req: Request, res: Response) {
    const { slug } = utils.input<IRedirectParams>(res, RequestSource.Params);
    res.set("Referrer-Policy", "no-referrer").set("X-Robots-Tag", "noindex");

    const found = await trackedLinkService.findBySlugForRedirect(slug);
    if (!found) return notActive(res, 404);
    const { link, campaign } = found;
    const organization = await organizationService.findById(link.organizationId);
    const destination =
      campaign.destinationChannel === DestinationChannel.EstatePage ? await estatePageDestination(link, campaign) : destinationFor(campaign);
    const live =
      link.status === TrackedLinkStatus.Active && campaignService.isLive(campaign) && organization?.status === OrganizationStatus.Active && destination;
    if (!live) return notActive(res, 410);

    try {
      await requestContext.runInOrganization(link.organizationId, async () =>
        trackedLinkService.recordClick({
          trackedLinkId: link._id,
          campaignId: campaign._id,
          clickedAt: new Date(),
          utm: trackedLinkService.utmFrom(req.query as Record<string, unknown>, link.utmDefaults),
          ipHash: req.ip ? authUtil.keyedHash(req.ip) : undefined,
          userAgentHash: authUtil.keyedHash((req.get("user-agent") ?? "").slice(0, 512)),
        })
      );
    } catch (error) {
      // The buyer still reaches the developer; the lost click is logged.
      Logging.error(`Link click not recorded for link ${String(link._id)}: ${(error as Error).message}`);
    }

    return res.set("Cache-Control", "no-store").redirect(302, destination);
  }
}

export const trackedLinkController = new TrackedLinkController();
