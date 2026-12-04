import { ClientSession, Types } from "mongoose";
import { Estate } from "./entity";
import { EstateStatus } from "./enum";
import { IEstate, IEstateInput, IEstateSummary, IListEstatesQuery, IPublicEstate } from "./interface";
import { utils } from "../utils";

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

  // Same name, any letter case, on another estate that isn't deleted.
  public async nameTaken(name: string, exceptId?: Types.ObjectId) {
    const filter: Record<string, unknown> = { name: new RegExp(`^${utils.escapeRegex(name.trim())}$`, "i") };
    if (exceptId) filter._id = { $ne: exceptId };
    return Boolean(await Estate.exists(filter));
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
    estate: Pick<IEstate, "_id" | "name" | "location" | "description" | "status" | "createdAt" | "updatedAt">,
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
      summary,
      createdAt: estate.createdAt,
      updatedAt: estate.updatedAt,
    };
  }
}

export const estateService = new EstateService();
