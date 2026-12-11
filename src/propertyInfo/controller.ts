import { Response } from "express";
import { publicHouse } from "../unit/house";
import { ClientSession, Types } from "mongoose";
import { CustomRequest, IQueryId } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { AppError, duplicateAs409 } from "../utils/error";
import { utils } from "../utils";
import { transactionUtil } from "../utils/transaction";
import { marketConfig } from "../config/market";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { IOrganization } from "../organization/interface";
import { Role } from "../user/enum";
import { estateService } from "../estate/service";
import { EstateStatus } from "../estate/enum";
import { PaymentPlan } from "../paymentPlan/entity";
import { estatePhotoService } from "../estatePhoto/service";
import { VIDEO_LINK_REFUSED, normalVideoUrl, videoHostOf } from "./media";
import { propertyInfoService } from "./service";
import { PropertyInfoStatus } from "./enum";
import { ICreateDraftInput, IListVersionsQuery, IPropertyInfoContent, IPropertyInfoContentInput, IPropertyInfoVersion } from "./interface";

const DRAFT_OPEN = "This estate already has a draft. Open it to keep editing.";
const NOT_FOUND = "Property information version not found.";

const loadEstate = async (estateId: Types.ObjectId | string, session?: ClientSession, forChange = true) => {
  const estate = await estateService.findById(estateId, session);
  if (!estate) throw new AppError(404, "Estate not found.");
  if (forChange && estate.status === EstateStatus.Archived) {
    throw new AppError(409, "This estate is archived. Restore it to change its property information.");
  }
  return estate;
};

// Only drafts change; say why anything else can't.
const loadDraft = async (id: string, session: ClientSession) => {
  const version = await propertyInfoService.findById(id, session);
  if (!version) throw new AppError(404, NOT_FOUND);
  if (version.status === PropertyInfoStatus.Approved) {
    throw new AppError(409, "An approved version can never change. Edit the information to start a new draft.");
  }
  if (version.status === PropertyInfoStatus.Discarded) throw new AppError(409, "This draft was discarded.");
  return version;
};

// Plans must be this estate's; title documents from the market's list;
// prices in the organisation's currency.
const checkContent = async (organization: IOrganization, estateId: Types.ObjectId, input: IPropertyInfoContentInput, session: ClientSession) => {
  const planIds = [...new Set(input.paymentPlans.map((line) => String(line.paymentPlanId)))];
  if (planIds.length !== input.paymentPlans.length) throw new AppError(400, "Each payment plan can be listed once.");
  if (planIds.length) {
    const found = await PaymentPlan.countDocuments({ _id: { $in: planIds }, estateId }).session(session);
    if (found !== planIds.length) throw new AppError(400, "Payment plans must be this estate's own plans.");
  }
  const codes = (marketConfig.get(organization.country)?.titleDocuments ?? []).map((document) => document.code);
  if (codes.length && input.titleDocuments.some((document) => !codes.includes(document.type))) {
    throw new AppError(400, "Please choose each title document from the list.");
  }
  if (input.noExtraFees && input.extraFees.length) throw new AppError(400, "Remove the extra fees, or untick \"No extra fees\".");
  const questionKeys = (marketConfig.get(organization.country)?.buyerQuestions ?? []).map((question) => question.key);
  const keys = input.faqs.flatMap((faq) => (faq.key ? [faq.key] : []));
  if (keys.some((key) => !questionKeys.includes(key))) throw new AppError(400, "Please choose each required question from the list.");
  if (new Set(keys).size !== keys.length) throw new AppError(400, "Each required question can be answered once.");
  // Photos: this estate's own uploads, each listed once.
  const photos = input.photos ?? [];
  const photoIds = [...new Set(photos.map((photo) => String(photo.photoId)))];
  if (photoIds.length !== photos.length) throw new AppError(400, "Each photo can be listed once.");
  if (photoIds.length && (await estatePhotoService.countOwn(estateId, photoIds)) !== photoIds.length) {
    throw new AppError(400, "Photos must be this estate's own uploads.");
  }
  // Videos: the site is worked out here, never taken from the request.
  const videos = (input.videos ?? []).map((video) => {
    const host = videoHostOf(video.url);
    if (!host) throw new AppError(400, VIDEO_LINK_REFUSED);
    return { url: normalVideoUrl(video.url), title: video.title, host };
  });
  return {
    ...input,
    photos,
    videos,
    prices: input.prices.map((price) => ({ ...price, house: publicHouse(price.house), currency: organization.currency })),
    extraFees: input.extraFees.map((fee) => ({ ...fee, currency: organization.currency })),
  } as IPropertyInfoContent;
};

const isEmpty = (content: IPropertyInfoContent) =>
  !content.prices.length &&
  !content.paymentPlans.length &&
  !content.titleDocuments.length &&
  !content.infrastructure.length &&
  !content.inspection.days.length &&
  !content.inspection.times &&
  !content.inspection.meetingPoint &&
  !content.approvedOffers.length &&
  !content.faqs.length &&
  !content.locationDescription &&
  !content.included?.length &&
  !content.extraFees?.length &&
  !content.noExtraFees &&
  !content.photos?.length &&
  !content.videos?.length;

const basedOnNumber = async (version: Pick<IPropertyInfoVersion, "basedOnVersionId">) =>
  version.basedOnVersionId ? (await propertyInfoService.versionNumbers([version.basedOnVersionId])).get(String(version.basedOnVersionId)) : undefined;

class PropertyInfoController {
  // Owner/Admins see every version; sales reps only approved ones.
  public async list(req: CustomRequest, res: Response) {
    const { estateId } = utils.input<IListVersionsQuery>(res, RequestSource.Query);
    // The estate check and the list are read together (P2-FIX).
    const [, versions] = await Promise.all([
      loadEstate(estateId, undefined, false),
      propertyInfoService.list(estateId, req.user!.role !== Role.OwnerAdmin),
    ]);
    const numbers = new Map(versions.map((version) => [String(version._id), version.version]));

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Property information versions fetched successfully.",
      data: {
        versions: versions.map((version) =>
          propertyInfoService.toSummary(version, version.basedOnVersionId ? numbers.get(String(version.basedOnVersionId)) : undefined)
        ),
      },
    });
  }

  public async get(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const version = await propertyInfoService.findById(id);
    if (!version || (req.user!.role !== Role.OwnerAdmin && version.status !== PropertyInfoStatus.Approved)) throw new AppError(404, NOT_FOUND);

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Property information fetched successfully.",
      data: { version: propertyInfoService.toPublic(version, await basedOnNumber(version)) },
    });
  }

  // A new draft starts from the latest approved version (or empty).
  public async createDraft(req: CustomRequest, res: Response) {
    const { estateId }: ICreateDraftInput = req.body;

    const draft = await transactionUtil
      .run(async (session) => {
        const estate = await loadEstate(estateId, session);
        const created = await propertyInfoService.createDraft(estate._id, req.userId!, session);
        await auditEventService.record(
          {
            action: AuditAction.PropertyInfoDraftCreated,
            entity: AuditEntity.PropertyInfo,
            entityId: created._id,
            details: { version: created.version, estateId: String(estate._id), estateName: estate.name },
          },
          session
        );
        return created;
      })
      .catch(duplicateAs409(DRAFT_OPEN));

    return utils.customResponse({
      status: 201,
      res,
      message: MessageResponse.Success,
      description: "Draft started.",
      data: { version: propertyInfoService.toPublic(draft, await basedOnNumber(draft)) },
    });
  }

  public async updateDraft(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);
    const input: IPropertyInfoContentInput = req.body.content;

    const draft = await transactionUtil.run(async (session) => {
      const existing = await loadDraft(id, session);
      const estate = await loadEstate(existing.estateId, session);
      const content = await checkContent(req.organization!, estate._id, input, session);
      await propertyInfoService.updateDraft(existing, content, session);
      await auditEventService.record(
        {
          action: AuditAction.PropertyInfoDraftUpdated,
          entity: AuditEntity.PropertyInfo,
          entityId: existing._id,
          details: { version: existing.version, estateId: String(estate._id), estateName: estate.name },
        },
        session
      );
      return existing;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Draft saved.",
      data: { version: propertyInfoService.toPublic(draft, await basedOnNumber(draft)) },
    });
  }

  // Any Owner/Admin may approve, including their own edit (Q42).
  public async approve(req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);

    const approved = await transactionUtil.run(async (session) => {
      const existing = await loadDraft(id, session);
      const estate = await loadEstate(existing.estateId, session);
      const content = existing.toObject().content as IPropertyInfoContent;
      if (isEmpty(content)) throw new AppError(400, "Add some information before approving.");
      // Questions added from suggestions wait for the developer's answer.
      const unanswered = content.faqs.filter((faq) => !faq.answer?.trim()).length;
      if (unanswered) throw new AppError(400, `Answer every buyer question before approving (${unanswered} without an answer).`);
      // Plans may have been removed since the draft was saved.
      await checkContent(req.organization!, estate._id, content, session);
      await propertyInfoService.approve(existing, req.userId!, session);
      await auditEventService.record(
        {
          action: AuditAction.PropertyInfoApproved,
          entity: AuditEntity.PropertyInfo,
          entityId: existing._id,
          details: { version: existing.version, estateId: String(estate._id), estateName: estate.name, contentHash: existing.contentHash },
        },
        session
      );
      return existing;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Property information approved. The AI uses this version from now on.",
      data: { version: propertyInfoService.toPublic(approved, await basedOnNumber(approved)) },
    });
  }

  public async discard(_req: CustomRequest, res: Response) {
    const { id } = utils.input<IQueryId>(res, RequestSource.Params);

    const discarded = await transactionUtil.run(async (session) => {
      const existing = await loadDraft(id, session);
      const estate = await loadEstate(existing.estateId, session, false);
      await propertyInfoService.discard(existing, session);
      await auditEventService.record(
        {
          action: AuditAction.PropertyInfoDiscarded,
          entity: AuditEntity.PropertyInfo,
          entityId: existing._id,
          details: { version: existing.version, estateId: String(estate._id), estateName: estate.name },
        },
        session
      );
      return existing;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Draft discarded.",
      data: { version: propertyInfoService.toPublic(discarded, await basedOnNumber(discarded)) },
    });
  }
}

export const propertyInfoController = new PropertyInfoController();
