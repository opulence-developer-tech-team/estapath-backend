import { ClientSession, Types } from "mongoose";
import { AiReadinessItem, EstateAiState } from "./enum";
import { IEstateAiStatus, IEstateReadiness, IMissingItem, IReadinessPlan } from "./interface";
import { PropertyInfoVersion } from "../propertyInfo/entity";
import { PropertyInfoStatus } from "../propertyInfo/enum";
import { IPropertyInfoContent } from "../propertyInfo/interface";
import { PaymentPlan } from "../paymentPlan/entity";
import { IMarketBuyerQuestion } from "../market/interface";
import { EstateStatus } from "../estate/enum";
import { IEstate } from "../estate/interface";

export const READINESS_LABELS: Record<AiReadinessItem, string> = {
  [AiReadinessItem.PricesAndPlans]: "Price and payment plans",
  [AiReadinessItem.LocationAndDirections]: "Location and directions",
  [AiReadinessItem.TitleDocuments]: "Title and documents",
  [AiReadinessItem.IncludedAndFees]: "What's included and extra fees",
  [AiReadinessItem.InspectionTimes]: "Inspection times",
  [AiReadinessItem.BuyerQuestions]: "Answers to common buyer questions",
};

const blank = (value: string | undefined | null) => !value || !value.trim();

/**
 * What's missing from one estate's approved information, item by item
 * (spec §15 item 13). Pure: the content (null when nothing is approved),
 * the estate's payment plans (not deleted) and the market's required
 * questions. Approved versions from before Phase 5a lack the newer fields,
 * which count as missing.
 */
export const missingItems = (content: Partial<IPropertyInfoContent> | null, plans: IReadinessPlan[], questions: IMarketBuyerQuestion[]): IMissingItem[] => {
  const info = content ?? {};
  const missing: IMissingItem[] = [];
  const add = (item: AiReadinessItem, details: string[]) => details.length && missing.push({ item, label: READINESS_LABELS[item], details });

  const planById = new Map(plans.map((plan) => [String(plan._id), plan]));
  const listed = info.paymentPlans ?? [];
  add(AiReadinessItem.PricesAndPlans, [
    ...(info.prices?.length ? [] : ["Add at least one price."]),
    ...(listed.length ? [] : ["List at least one payment plan."]),
    ...listed.flatMap((line) => {
      const plan = planById.get(String(line.paymentPlanId));
      if (!plan) return ["A listed payment plan was deleted. Remove it from the information."];
      return plan.isActive ? [] : [`"${plan.name}" is no longer on offer. Remove it or put it back on offer.`];
    }),
  ]);

  add(AiReadinessItem.LocationAndDirections, blank(info.locationDescription) ? ["Describe the location and how to get there."] : []);
  add(AiReadinessItem.TitleDocuments, info.titleDocuments?.length ? [] : ["List the title documents and their status."]);
  add(AiReadinessItem.IncludedAndFees, [
    ...(info.included?.length ? [] : ["List what the price includes."]),
    ...(info.extraFees?.length || info.noExtraFees ? [] : ['Add the extra fees, or tick "No extra fees".']),
  ]);
  add(AiReadinessItem.InspectionTimes, [
    ...(info.inspection?.days?.length ? [] : ["Choose the inspection days."]),
    ...(blank(info.inspection?.times) ? ["Give the inspection times."] : []),
  ]);

  const answered = new Set((info.faqs ?? []).filter((faq) => faq.key && !blank(faq.answer)).map((faq) => faq.key));
  add(
    AiReadinessItem.BuyerQuestions,
    questions.filter((question) => !answered.has(question.key)).map((question) => `Answer: ${question.question}`)
  );
  return missing;
};

export const toReadiness = (missing: IMissingItem[], approvedVersion: number | null): IEstateReadiness => ({
  ready: missing.length === 0,
  approvedVersion,
  missing,
  missingCount: missing.reduce((total, item) => total + item.details.length, 0),
});

// On, off, or on but handed to a person; an archived estate's AI never works.
export const aiState = (estate: Pick<IEstate, "ai" | "status">, readiness: IEstateReadiness): EstateAiState => {
  if (!estate.ai?.enabled) return EstateAiState.Off;
  return readiness.ready && estate.status === EstateStatus.Active ? EstateAiState.Active : EstateAiState.Inactive;
};

type EstateForAi = Pick<IEstate, "_id" | "ai" | "status">;

// Everything is read in the request's organisation (tenant plugin).
class AiReadinessService {
  // The latest approved content of each estate.
  public async approvedContent(estateIds: Types.ObjectId[], session?: ClientSession) {
    const rows: { _id: Types.ObjectId; version: number; content: IPropertyInfoContent }[] = await PropertyInfoVersion.aggregate([
      { $match: { estateId: { $in: estateIds }, status: PropertyInfoStatus.Approved } },
      { $sort: { version: -1 } },
      { $group: { _id: "$estateId", version: { $first: "$version" }, content: { $first: "$content" } } },
    ]).session(session ?? null);
    return new Map(rows.map((row) => [String(row._id), row]));
  }

  public async plansByEstate(estateIds: Types.ObjectId[], session?: ClientSession) {
    const plans = await PaymentPlan.find({ estateId: { $in: estateIds } })
      .select("estateId name isActive")
      .session(session ?? null)
      .lean<(IReadinessPlan & { estateId: Types.ObjectId })[]>();
    const byEstate = new Map<string, IReadinessPlan[]>();
    for (const plan of plans) byEstate.set(String(plan.estateId), [...(byEstate.get(String(plan.estateId)) ?? []), plan]);
    return byEstate;
  }

  // Each estate's readiness and AI state, read together.
  public async forEstates(estates: EstateForAi[], questions: IMarketBuyerQuestion[], session?: ClientSession) {
    const ids = estates.map((estate) => estate._id);
    const result = new Map<string, IEstateAiStatus>();
    if (!ids.length) return result;
    const [approved, plans] = await Promise.all([this.approvedContent(ids, session), this.plansByEstate(ids, session)]);
    for (const estate of estates) {
      const key = String(estate._id);
      const version = approved.get(key);
      const readiness = toReadiness(missingItems(version?.content ?? null, plans.get(key) ?? [], questions), version?.version ?? null);
      result.set(key, {
        enabled: Boolean(estate.ai?.enabled),
        state: aiState(estate, readiness),
        ...(estate.ai?.changedAt && { changedAt: estate.ai.changedAt }),
        readiness,
      });
    }
    return result;
  }

  public async forEstate(estate: EstateForAi, questions: IMarketBuyerQuestion[], session?: ClientSession) {
    return (await this.forEstates([estate], questions, session)).get(String(estate._id))!;
  }
}

export const aiReadinessService = new AiReadinessService();
