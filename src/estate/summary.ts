import { IEstate, IEstateSummary } from "./interface";
import { aiReadinessService } from "../ai/readiness";
import { IMarketBuyerQuestion } from "../market/interface";
import { unitService } from "../unit/service";
import { paymentPlanService } from "../paymentPlan/service";
import { propertyInfoService } from "../propertyInfo/service";

// Counts for the estates list and the estate page: units by status, active
// payment plans, and the property information state. Each slice adds its
// part; everything is read in the request's organisation.
class EstateSummaryService {
  public async forEstates(estates: Pick<IEstate, "_id" | "ai" | "status">[], questions: IMarketBuyerQuestion[]): Promise<Map<string, IEstateSummary>> {
    const summaries = new Map<string, IEstateSummary>();
    const estateIds = estates.map((estate) => estate._id);
    if (estateIds.length === 0) return summaries;
    // Independent reads, sent together (P2-FIX).
    const [units, plans, info, ai] = await Promise.all([
      unitService.countsByEstate(estateIds),
      paymentPlanService.activeCountsByEstate(estateIds),
      propertyInfoService.stateByEstate(estateIds),
      aiReadinessService.forEstates(estates, questions),
    ]);
    for (const id of estateIds) {
      const status = ai.get(String(id))!;
      summaries.set(String(id), {
        units: units.get(String(id)) ?? unitService.emptyCounts(),
        paymentPlans: plans.get(String(id)) ?? 0,
        propertyInfo: info.get(String(id)) ?? { approvedVersion: null, hasDraft: false },
        ai: { enabled: status.enabled, state: status.state, ready: status.readiness.ready, missingCount: status.readiness.missingCount },
      });
    }
    return summaries;
  }
}

export const estateSummaryService = new EstateSummaryService();
