import { Request, Response } from "express";
import { Types } from "mongoose";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { AppError } from "../utils/error";
import { utils } from "../utils";
import { authUtil } from "../utils/auth";
import { phoneUtil } from "../utils/phone";
import Logging from "../utils/loggin";
import { requestContext } from "../utils/requestContext";
import { transactionUtil } from "../utils/transaction";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { estateService, estatePageUrl } from "../estate/service";
import { EstateStatus } from "../estate/enum";
import { IEstate, IEstatePageInput } from "../estate/interface";
import { propertyInfoService } from "../propertyInfo/service";
import { estatePhotoService } from "../estatePhoto/service";
import { PhotoSize } from "../estatePhoto/enum";
import { prefillWithRef } from "../campaign/constants";
import { estatePageService, IPublishedPage } from "./service";
import { PageVisitKind } from "./enum";
import { PAGE_GONE_HTML, PAGE_LIMITS, PAGE_NOT_AVAILABLE, pageMessage } from "./constants";
import { IPagePhotoParams, IPageSlugParams, IPageStatsQuery, IPageVisitInput, IShareInput } from "./interface";

const ESTATE_NOT_FOUND = "Estate not found.";

// Public answers: never stored by a shared cache, never indexed unless the
// developer chose so (the page itself sets that).
const publicHeaders = (res: Response) => res.set("X-Robots-Tag", "noindex").set("Referrer-Policy", "no-referrer");

const notAvailable = (res: Response) =>
  utils.customResponse({ status: 404, res, message: MessageResponse.Error, description: PAGE_NOT_AVAILABLE, data: null });

// The hashed IP and browser of a public request.
const visitor = (req: Request) => ({
  ipHash: req.ip ? authUtil.keyedHash(req.ip) : undefined,
  userAgentHash: authUtil.keyedHash((req.get("user-agent") ?? "").slice(0, 512)),
});

class EstatePageController {
  // GET /public/estate-pages/:slug — what the page shows.
  public async page(_req: Request, res: Response) {
    const { slug } = utils.input<IPageSlugParams>(res, RequestSource.Params);
    publicHeaders(res).set("Cache-Control", "no-store");
    const page = await estatePageService.published(slug);
    if (!page) return notAvailable(res);
    const view = await requestContext.runInOrganization(page.estate.organizationId, () => estatePageService.view(page));
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Estate page fetched.", data: { page: view } });
  }

  // POST /public/estate-pages/:slug/visits — sent by the page's script, so
  // link-preview robots (which don't run scripts) aren't counted.
  public async visit(req: Request, res: Response) {
    const { slug } = utils.input<IPageSlugParams>(res, RequestSource.Params);
    const input: IPageVisitInput = req.body;
    publicHeaders(res).set("Cache-Control", "no-store");
    const page = await estatePageService.published(slug);
    if (!page) return notAvailable(res);
    await requestContext.runInOrganization(page.estate.organizationId, async () => {
      const source = await estatePageService.attribution(page.estate, input);
      await estatePageService.record({ estateId: page.estate._id, kind: PageVisitKind.View, visitedAt: new Date(), ...this.ids(source), ...visitor(req) });
    });
    return res.status(204).end();
  }

  // GET /public/estate-pages/:slug/whatsapp — the WhatsApp button: the tap
  // is written first, then the buyer goes to the company's chat with a
  // message naming the estate and, from a campaign, its reference code.
  public async whatsapp(req: Request, res: Response) {
    const { slug } = utils.input<IPageSlugParams>(res, RequestSource.Params);
    const input = utils.input<IPageVisitInput>(res, RequestSource.Query);
    publicHeaders(res).set("Cache-Control", "no-store");
    const page = await estatePageService.published(slug);
    const phone = page?.organization.settings?.salesPhoneE164;
    if (!page || !phone) return res.status(404).type("html").send(PAGE_GONE_HTML);

    const source = await requestContext.runInOrganization(page.estate.organizationId, () => estatePageService.attribution(page.estate, input));
    try {
      await requestContext.runInOrganization(page.estate.organizationId, () =>
        estatePageService.record({ estateId: page.estate._id, kind: PageVisitKind.WhatsApp, visitedAt: new Date(), ...this.ids(source), ...visitor(req) })
      );
    } catch (error) {
      // The buyer still reaches the developer; the lost tap is logged.
      Logging.error(`Estate page WhatsApp tap not recorded for estate ${String(page.estate._id)}: ${(error as Error).message}`);
    }
    const message = source.refCode ? prefillWithRef(pageMessage(page.estate.name), source.refCode) : pageMessage(page.estate.name);
    return res.redirect(302, `https://wa.me/${phoneUtil.digits(phone)}?text=${encodeURIComponent(message)}`);
  }

  // GET /public/estate-pages/:slug/photos/:photoId/:size — only photos the
  // approved version lists, only while the page is shown.
  public async photo(_req: Request, res: Response) {
    const { slug, photoId, size } = utils.input<IPagePhotoParams>(res, RequestSource.Params);
    publicHeaders(res);
    const page = await estatePageService.published(slug);
    const photo = page ? await requestContext.runInOrganization(page.estate.organizationId, () => estatePageService.pagePhoto(page, photoId)) : null;
    if (!photo) return res.status(404).set("Cache-Control", "no-store").end();
    const { variant, bytes } = await estatePhotoService.bytesOf(photo, size as PhotoSize);
    // A few minutes: unpublishing takes effect soon even where a copy is kept.
    res.set("Cache-Control", "public, max-age=300");
    res.set("Cross-Origin-Resource-Policy", "cross-origin");
    res.set("Content-Security-Policy", "default-src 'none'; sandbox");
    return res.status(200).type(variant.mimeType).send(bytes);
  }

  private ids(source: Awaited<ReturnType<typeof estatePageService.attribution>>) {
    return {
      ...(source.campaignId && { campaignId: source.campaignId }),
      ...(source.trackedLinkId && { trackedLinkId: source.trackedLinkId }),
      ...(source.shareId && { shareId: source.shareId }),
      ...(source.sharedBy && { sharedBy: source.sharedBy }),
    };
  }

  // PATCH /estates/:id/page — Owner/Admin. Publishing needs an active estate
  // with approved information; the address is made once and kept.
  public async setPage(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IEstatePageInput = req.body;

    for (let attempt = 1; ; attempt++) {
      try {
        const estate = await transactionUtil.run(async (session) => {
          const existing = await estateService.findById(id, session);
          if (!existing) throw new AppError(404, ESTATE_NOT_FOUND);
          if (input.published) {
            if (existing.status === EstateStatus.Archived) throw new AppError(409, "This estate is archived. Restore it to publish its page.");
            if (!(await propertyInfoService.latestApproved(existing._id, session))) {
              throw new AppError(409, "Approve the property information first: the page shows approved information only.");
            }
          }
          const wasPublished = Boolean(existing.page?.published);
          const searchBefore = Boolean(existing.page?.searchEngines);
          existing.set("page.published", input.published);
          if (input.searchEngines !== undefined) existing.set("page.searchEngines", input.searchEngines);
          if (input.published && !existing.page?.slug) existing.set("page.slug", estatePageService.newSlug(existing.name));
          if (!existing.isModified("page")) return existing;
          existing.set("page.changedBy", req.userId);
          existing.set("page.changedAt", new Date());
          await existing.save({ session });
          const details = { name: existing.name, url: existing.page?.slug ? estatePageUrl(existing.page.slug) : undefined };
          if (wasPublished !== input.published) {
            await auditEventService.record(
              { action: input.published ? AuditAction.EstatePagePublished : AuditAction.EstatePageUnpublished, entity: AuditEntity.Estate, entityId: existing._id, details },
              session
            );
          }
          if (searchBefore !== Boolean(existing.page?.searchEngines)) {
            await auditEventService.record(
              { action: AuditAction.EstatePageSearchEnginesChanged, entity: AuditEntity.Estate, entityId: existing._id, details: { ...details, searchEngines: Boolean(existing.page?.searchEngines) } },
              session
            );
          }
          return existing;
        });
        return utils.customResponse({
          status: 200,
          res,
          message: MessageResponse.Success,
          description: estate.page?.published ? "Estate page published." : "Estate page unpublished.",
          data: { estate: estateService.toPublic(estate) },
        });
      } catch (error) {
        // The rare address clash: a new tail, again.
        if ((error as { code?: number })?.code !== 11000 || attempt >= PAGE_LIMITS.slugAttempts) throw error;
      }
    }
  }

  // POST /estates/shares — anyone signed in (reps share). Only published
  // estates; each link carries the share's code, so visits name who shared.
  public async share(req: CustomRequest, res: Response) {
    const { estateIds }: IShareInput = req.body;
    const estates = await Promise.all(estateIds.map((estateId) => estateService.findById(estateId)));
    if (estates.some((estate) => !estate)) throw new AppError(404, ESTATE_NOT_FOUND);
    const found = estates as IEstate[];
    const hidden = found.filter((estate) => !estate.page?.published || !estate.page.slug || estate.status !== EstateStatus.Active);
    if (hidden.length) {
      throw new AppError(409, `${hidden.map((estate) => estate.name).join(", ")}: the estate page isn't published yet, so it can't be shared.`);
    }

    for (let attempt = 1; ; attempt++) {
      try {
        const share = await estatePageService.createShare({ code: estatePageService.newShareCode(), estateIds: found.map((estate) => estate._id as Types.ObjectId), sharedBy: req.userId! });
        return utils.customResponse({
          status: 201,
          res,
          message: MessageResponse.Success,
          description: "Share links made.",
          data: {
            share: {
              code: share.code,
              links: found.map((estate) => ({
                estateId: String(estate._id),
                name: estate.name,
                area: estate.location?.area,
                city: estate.location?.city,
                url: `${estatePageUrl(estate.page!.slug!)}?s=${share.code}`,
              })),
            },
          },
        });
      } catch (error) {
        if ((error as { code?: number })?.code !== 11000 || attempt >= PAGE_LIMITS.slugAttempts) throw error;
      }
    }
  }

  // GET /estates/:id/page-stats?days= — Owner/Admin.
  public async stats(_req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const { days } = utils.input<IPageStatsQuery>(res, RequestSource.Query);
    const estate = await estateService.findById(id);
    if (!estate) throw new AppError(404, ESTATE_NOT_FOUND);
    const stats = await estatePageService.stats(estate._id, days ?? PAGE_LIMITS.statsDefaultDays);
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Estate page visits fetched.", data: { stats } });
  }
}

export const estatePageController = new EstatePageController();
