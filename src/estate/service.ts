import { ClientSession, Types } from "mongoose";
import { Estate } from "./entity";
import { EstateStatus } from "./enum";
import { IEstate, IEstateInput, IEstateSummary, IListEstatesQuery, IPublicEstate } from "./interface";
import { CASE_INSENSITIVE } from "../utils/collation";
import config from "../config";

// The buyer-facing address of an estate page.
export const estatePageUrl = (slug: string) => `${config.app.appUrl.replace(/\/$/, "")}/e/${slug}`;

// Every query here runs in the request's organisation (tenant plugin).
class EstateService {
  public async createEstate(input: IEstateInput & { createdBy: Types.ObjectId }, session?: ClientSession) {
    const [estate] = await Estate.create([input], { session });
    return estate;
  }

  public async list(query: IListEstatesQuery) {
    return Estate.find(query.status ? { status: query.status } : {}).sort({ status: 1, name: 1 }).lean();
  }

  public async findById(id: Types.ObjectId | string, session?: ClientSession) {
    return Estate.findById(id).session(session ?? null);
  }

  // Same name, any letter case, on another estate that isn't deleted. Uses
  // the unique index's collation, so it agrees with what the index refuses.
  // How many of these estates exist in the organisation (for buyer interests).
  public async countByIds(ids: Types.ObjectId[], session?: ClientSession) {
    if (ids.length === 0) return 0;
    return Estate.countDocuments({ _id: { $in: ids } }).session(session ?? null);
  }

  public async nameTaken(name: string, exceptId?: Types.ObjectId, session?: ClientSession) {
    const filter: Record<string, unknown> = { name: name.trim() };
    if (exceptId) filter._id = { $ne: exceptId };
    return Boolean(await Estate.exists(filter).collation(CASE_INSENSITIVE).session(session ?? null));
  }

  public async update(estate: IEstate, input: IEstateInput, session?: ClientSession) {
    estate.set({ name: input.name, location: input.location, description: input.description });
    return estate.save({ session });
  }

  public async setStatus(estate: IEstate, status: EstateStatus, session?: ClientSession) {
    estate.status = status;
    return estate.save({ session });
  }

  public toPublic(
    estate: Pick<IEstate, "_id" | "name" | "location" | "description" | "status" | "page" | "createdAt" | "updatedAt">,
    summary?: IEstateSummary
  ): IPublicEstate {
    return {
      id: String(estate._id),
      name: estate.name,
      location: {
        region: estate.location?.region,
        city: estate.location?.city,
        area: estate.location?.area,
        address: estate.location?.address,
        mapUrl: estate.location?.mapUrl,
      },
      description: estate.description,
      status: estate.status,
      page: {
        published: Boolean(estate.page?.published),
        ...(estate.page?.slug && { url: estatePageUrl(estate.page.slug) }),
        searchEngines: Boolean(estate.page?.searchEngines),
      },
      summary,
      createdAt: estate.createdAt,
      updatedAt: estate.updatedAt,
    };
  }
}

export const estateService = new EstateService();
