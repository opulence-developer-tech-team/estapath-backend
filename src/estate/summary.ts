import { Types } from "mongoose";
import { IEstateSummary } from "./interface";
import { unitService } from "../unit/service";

// Counts for the estates list and the estate page: units by status, active
// payment plans, and the property information state. Each slice adds its
// part; everything is read in the request's organisation.
class EstateSummaryService {
  public async forEstates(estateIds: Types.ObjectId[]): Promise<Map<string, IEstateSummary>> {
    const summaries = new Map<string, IEstateSummary>();
    const units = await unitService.countsByEstate(estateIds);
    for (const id of estateIds) {
      summaries.set(String(id), {
        units: units.get(String(id)) ?? unitService.emptyCounts(),
        paymentPlans: 0,
        propertyInfo: { approvedVersion: null, hasDraft: false },
      });
    }
    return summaries;
  }
}

export const estateSummaryService = new EstateSummaryService();
