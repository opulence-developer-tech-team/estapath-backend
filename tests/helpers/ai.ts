import TestAgent from "supertest/lib/agent";
import { marketConfig } from "../../src/config/market";

// Everything the AI gate needs (spec §15 item 13), for an estate whose
// payment plan is planId. Tests take items out to make it incomplete.
export const readyContent = (planId: string) => ({
  prices: [{ unitType: "plot", sizeLabel: "500 sqm", priceMinor: 1_500_000_000 }],
  paymentPlans: [{ paymentPlanId: planId, summary: "30% deposit, then 12 monthly instalments" }],
  titleDocuments: [{ type: "c_of_o", status: "obtained" }],
  infrastructure: [{ item: "Perimeter fence", status: "done" }],
  inspection: { days: ["saturday"], times: "10am to 2pm", meetingPoint: "Estate gate", videoAvailable: false },
  approvedOffers: [],
  faqs: marketConfig.buyerQuestions("NG").map((question) => ({ key: question.key, question: question.question, answer: `Approved answer about ${question.key}.` })),
  locationDescription: "APPROVED-LOCATION: five minutes from the expressway, turn left at the junction.",
  included: ["Survey plan", "Perimeter fence"],
  extraFees: [{ name: "Development levy", amountMinor: 50_000_000, whenPaid: "before_building" }],
  noExtraFees: false,
});

export type IContent = ReturnType<typeof readyContent>;

const PLAN = { name: "12 months", depositType: "percent", depositBasisPoints: 3000, instalmentCount: 12, instalmentAmountRule: "equal_split" };

// Saves content into a new draft and approves it; returns the version id.
export const approveContent = async (owner: TestAgent, estateId: string, content: unknown) => {
  const draft = await owner.post("/api/v1/property-info").send({ estateId });
  if (draft.status !== 201) throw new Error(`draft failed: ${JSON.stringify(draft.body)}`);
  const id = draft.body.data.version.id as string;
  const saved = await owner.patch(`/api/v1/property-info/${id}`).send({ content });
  if (saved.status !== 200) throw new Error(`save failed: ${JSON.stringify(saved.body)}`);
  const approved = await owner.patch(`/api/v1/property-info/${id}/approve`);
  if (approved.status !== 200) throw new Error(`approve failed: ${JSON.stringify(approved.body)}`);
  return id;
};

// A new estate with a plan and approved information, edited by `change`
// (identity: complete).
export const estateWithInfo = async (owner: TestAgent, name: string, change: (content: IContent) => unknown = (content) => content) => {
  const estate = await owner.post("/api/v1/estates").send({ name });
  if (estate.status !== 201) throw new Error(`estate failed: ${JSON.stringify(estate.body)}`);
  const estateId = estate.body.data.estate.id as string;
  const plan = await owner.post("/api/v1/payment-plans").send({ estateId, ...PLAN });
  if (plan.status !== 201) throw new Error(`plan failed: ${JSON.stringify(plan.body)}`);
  const planId = plan.body.data.paymentPlan.id as string;
  const versionId = await approveContent(owner, estateId, change(readyContent(planId)));
  return { estateId, planId, versionId };
};

export const switchAi = (agent: TestAgent, estateId: string, enabled: boolean) => agent.patch(`/api/v1/ai/estates/${estateId}`).send({ enabled });

export const suggest = (agent: TestAgent, estateId: string) => agent.post(`/api/v1/ai/estates/${estateId}/suggest-questions`);

// A ready estate with its AI on.
export const activeEstate = async (owner: TestAgent, name: string) => {
  const estate = await estateWithInfo(owner, name);
  const res = await switchAi(owner, estate.estateId, true);
  if (res.status !== 200) throw new Error(`switch failed: ${JSON.stringify(res.body)}`);
  return estate;
};

// A valid answer for "Suggest buyer questions".
export const questionsAnswer = (...questions: string[]) =>
  JSON.stringify({ questions: questions.map((question) => ({ question, reason: "Buyers ask this often." })) });
