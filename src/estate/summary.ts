import { Types } from "mongoose";
import { IEstateSummary } from "./interface";
import { unitService } from "../unit/service";
import { paymentPlanService } from "../paymentPlan/service";
import { propertyInfoService } from "../propertyInfo/service";

// Counts for the estates list and the estate page: units by status, active
// payment plans, and the property information state. Each slice adds its
// part; everything is read in the request's organisation.
class EstateSummaryService {
  public async forEstates(estateIds: Types.ObjectId[]): Promise<Map<string, IEstateSummary>> {
    const summaries = new Map<string, IEstateSummary>();
    if (estateIds.length === 0) return summaries;
    // Independent reads, sent together (P2-FIX).
    const [units, plans, info] = await Promise.all([
      unitService.countsByEstate(estateIds),
      paymentPlanService.activeCountsByEstate(estateIds),
      propertyInfoService.stateByEstate(estateIds),
    ]);
    for (const id of estateIds) {
      summaries.set(String(id), {
        units: units.get(String(id)) ?? unitService.emptyCounts(),
        paymentPlans: plans.get(String(id)) ?? 0,
        propertyInfo: info.get(String(id)) ?? { approvedVersion: null, hasDraft: false },
      });
    }
    return summaries;
  }
}

export const estateSummaryService = new EstateSummaryService();
