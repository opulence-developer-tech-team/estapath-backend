import { Types } from "mongoose";
import { IEstateSummary } from "./interface";

// Counts for the estates list and the estate page: units by status, active
// payment plans, and the property information state. Each slice adds its
// part; everything is read in the request's organisation.
class EstateSummaryService {
  public async forEstates(estateIds: Types.ObjectId[]): Promise<Map<string, IEstateSummary>> {
    const summaries = new Map<string, IEstateSummary>();
    for (const id of estateIds) {
      summaries.set(String(id), {
        units: { total: 0, available: 0, reserved: 0, sold: 0, allocated: 0 },
        paymentPlans: 0,
        propertyInfo: { approvedVersion: null, hasDraft: false },
      });
    }
    return summaries;
  }
}

export const estateSummaryService = new EstateSummaryService();
