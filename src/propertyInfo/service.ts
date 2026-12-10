import { ClientSession, Types } from "mongoose";
import { PropertyInfoVersion } from "./entity";
import { PropertyInfoStatus } from "./enum";
import { IApprovedForAi, IPropertyInfoContent, IPropertyInfoVersion, IPublicVersion, IPublicVersionSummary } from "./interface";
import { Estate } from "../estate/entity";
import { EstateStatus } from "../estate/enum";

type VersionFields = Pick<
  IPropertyInfoVersion,
  "_id" | "estateId" | "version" | "status" | "basedOnVersionId" | "createdAt" | "updatedAt" | "approvedAt" | "content" | "contentHash"
>;

const EMPTY_CONTENT = (): IPropertyInfoContent => ({
  prices: [],
  paymentPlans: [],
  titleDocuments: [],
  infrastructure: [],
  inspection: { days: [], videoAvailable: false },
  approvedOffers: [],
  faqs: [],
  included: [],
  extraFees: [],
  noExtraFees: false,
  photos: [],
  videos: [],
});

// Every query here runs in the request's organisation (tenant plugin).
class PropertyInfoService {
  // The next number for the estate, read inside the caller's transaction;
  // the unique { estateId, version } index refuses a clash.
  public async createDraft(estateId: Types.ObjectId, createdBy: Types.ObjectId, session: ClientSession) {
    const [latest] = await PropertyInfoVersion.find({ estateId }).sort({ version: -1 }).limit(1).session(session).lean();
    const approved = await this.latestApproved(estateId, session);
    const [draft] = await PropertyInfoVersion.create(
      [
        {
          estateId,
          version: (latest?.version ?? 0) + 1,
          status: PropertyInfoStatus.Draft,
          basedOnVersionId: approved?._id,
          content: approved ? approved.content : EMPTY_CONTENT(),
          createdBy,
        },
      ],
      { session }
    );
    return draft;
  }

  public async latestApproved(estateId: Types.ObjectId | string, session?: ClientSession) {
    return PropertyInfoVersion.findOne({ estateId, status: PropertyInfoStatus.Approved })
      .sort({ version: -1 })
      .session(session ?? null)
      .lean();
  }

  // Newest first. Sales reps see approved versions only.
  public async list(estateId: Types.ObjectId | string, approvedOnly: boolean) {
    return PropertyInfoVersion.find({ estateId, ...(approvedOnly && { status: PropertyInfoStatus.Approved }) })
      .select("-content")
      .sort({ version: -1 })
      .lean();
  }

  public async findById(id: Types.ObjectId | string, session?: ClientSession) {
    return PropertyInfoVersion.findById(id).session(session ?? null);
  }

  public async versionNumbers(ids: Types.ObjectId[]) {
    const rows = await PropertyInfoVersion.find({ _id: { $in: ids } }).select("version").lean();
    return new Map(rows.map((row) => [String(row._id), row.version]));
  }

  public async updateDraft(draft: IPropertyInfoVersion, content: IPropertyInfoContent, session: ClientSession) {
    draft.content = content;
    return draft.save({ session });
  }

  public async approve(draft: IPropertyInfoVersion, approvedBy: Types.ObjectId, session: ClientSession) {
    draft.set({ status: PropertyInfoStatus.Approved, approvedBy, approvedAt: new Date() });
    return draft.save({ session });
  }

  public async discard(draft: IPropertyInfoVersion, session: ClientSession) {
    draft.status = PropertyInfoStatus.Discarded;
    return draft.save({ session });
  }

  // The latest approved version number and whether a draft is open, per estate.
  public async stateByEstate(estateIds: Types.ObjectId[]) {
    const rows: { _id: Types.ObjectId; approvedVersion: number | null; drafts: number }[] = await PropertyInfoVersion.aggregate([
      { $match: { estateId: { $in: estateIds }, status: { $in: [PropertyInfoStatus.Approved, PropertyInfoStatus.Draft] } } },
      {
        $group: {
          _id: "$estateId",
          approvedVersion: { $max: { $cond: [{ $eq: ["$status", PropertyInfoStatus.Approved] }, "$version", null] } },
          drafts: { $sum: { $cond: [{ $eq: ["$status", PropertyInfoStatus.Draft] }, 1, 0] } },
        },
      },
    ]);
    return new Map(rows.map((row) => [String(row._id), { approvedVersion: row.approvedVersion ?? null, hasDraft: row.drafts > 0 }]));
  }

  /**
   * The one read for AI functions (spec §13, Phase 2): the latest APPROVED
   * version of an active estate in the current organisation, or null.
   * Drafts and discarded versions are never returned; nor is anything from
   * an archived or deleted estate, or from another organisation (the tenant
   * plugin scopes both queries).
   */
  public async getApprovedForAi(estateId: Types.ObjectId | string): Promise<IApprovedForAi | null> {
    if (!Types.ObjectId.isValid(estateId)) return null;
    const estate = await Estate.findOne({ _id: estateId, status: EstateStatus.Active }).lean();
    if (!estate) return null;
    const approved = await PropertyInfoVersion.findOne({ estateId: estate._id, status: PropertyInfoStatus.Approved }).sort({ version: -1 }).lean();
    if (!approved || approved.status !== PropertyInfoStatus.Approved) return null;
    return {
      estate: { id: String(estate._id), name: estate.name, location: estate.location },
      version: approved.version,
      approvedAt: approved.approvedAt!,
      contentHash: approved.contentHash,
      content: approved.content,
    };
  }

  public toSummary(version: Omit<VersionFields, "content" | "contentHash">, basedOn?: number): IPublicVersionSummary {
    return {
      id: String(version._id),
      estateId: String(version.estateId),
      version: version.version,
      status: version.status,
      ...(basedOn !== undefined && { basedOnVersion: basedOn }),
      createdAt: version.createdAt,
      updatedAt: version.updatedAt,
      ...(version.approvedAt && { approvedAt: version.approvedAt }),
    };
  }

  public toPublic(version: VersionFields, basedOn?: number): IPublicVersion {
    const plain = "toObject" in version && typeof version.toObject === "function" ? (version.toObject() as VersionFields) : version;
    return { ...this.toSummary(plain, basedOn), content: plain.content, contentHash: plain.contentHash };
  }
}

export const propertyInfoService = new PropertyInfoService();
