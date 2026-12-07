import { Types } from "mongoose";
import { AiRun } from "./entity";
import { IAiRun, IAiRunInput, IAiRunSummary } from "./interface";
import { UnscopedReason } from "../utils/enum";

// The calendar month (UTC) a date falls in: [start, next month's start).
export const monthRange = (at = new Date()) => {
  const start = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
  const end = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
  return { start, end, key: start.toISOString().slice(0, 7) };
};

const sumCost = (rows: { total: number }[]) => rows[0]?.total ?? 0;

class AiRunService {
  // Written on its own, not in the caller's transaction: a run is metered
  // and audited even when what follows it fails.
  public async record(input: IAiRunInput) {
    return AiRun.create(input);
  }

  // This organisation's spend this month (tenant-scoped by the plugin).
  public async organizationSpend(at = new Date()) {
    const { start, end } = monthRange(at);
    return sumCost(await AiRun.aggregate([{ $match: { createdAt: { $gte: start, $lt: end } } }, { $group: { _id: null, total: { $sum: "$costMicroUsd" } } }]));
  }

  // Every organisation's spend this month: the platform cap.
  public async platformSpend(at = new Date()) {
    const { start, end } = monthRange(at);
    return sumCost(
      await AiRun.aggregate([{ $match: { createdAt: { $gte: start, $lt: end } } }, { $group: { _id: null, total: { $sum: "$costMicroUsd" } } }]).option({
        unscoped: UnscopedReason.PlatformAiSpend,
      } as Record<string, unknown>)
    );
  }

  // This month's spend of several organisations (platform admin list).
  public async spendByOrganization(organizationIds: Types.ObjectId[], at = new Date()) {
    if (!organizationIds.length) return new Map<string, number>();
    const { start, end } = monthRange(at);
    const rows: { _id: Types.ObjectId; total: number }[] = await AiRun.aggregate([
      { $match: { organizationId: { $in: organizationIds }, createdAt: { $gte: start, $lt: end } } },
      { $group: { _id: "$organizationId", total: { $sum: "$costMicroUsd" } } },
    ]).option({ unscoped: UnscopedReason.PlatformAiSpend } as Record<string, unknown>);
    return new Map(rows.map((row) => [String(row._id), row.total]));
  }

  // The month's runs, newest first, and totals per task.
  public async forMonth(at: Date, limit: number) {
    const { start, end } = monthRange(at);
    const match = { createdAt: { $gte: start, $lt: end } };
    const [runs, totals] = await Promise.all([
      AiRun.find(match).sort({ createdAt: -1 }).limit(limit).lean<IAiRun[]>(),
      AiRun.aggregate<{ _id: string; runs: number; costMicroUsd: number; inputTokens: number; outputTokens: number }>([
        { $match: match },
        { $group: { _id: "$task", runs: { $sum: 1 }, costMicroUsd: { $sum: "$costMicroUsd" }, inputTokens: { $sum: "$inputTokens" }, outputTokens: { $sum: "$outputTokens" } } },
      ]),
    ]);
    return { runs, totals };
  }

  public toSummary(run: IAiRun, estates: Map<string, string>, users: Map<string, string>): IAiRunSummary {
    const estateId = run.estateId ? String(run.estateId) : undefined;
    return {
      id: String(run._id),
      task: run.task,
      model: run.llmModel,
      outcome: run.outcome,
      ...(run.errorCode && { errorCode: run.errorCode }),
      ...(estateId && { estate: { id: estateId, name: estates.get(estateId) ?? "Deleted estate" } }),
      inputTokens: run.inputTokens,
      outputTokens: run.outputTokens,
      costMicroUsd: run.costMicroUsd,
      latencyMs: run.latencyMs,
      suggestionCount: run.suggestionCount,
      requestedBy: users.has(String(run.requestedBy)) ? { id: String(run.requestedBy), name: users.get(String(run.requestedBy))! } : null,
      createdAt: run.createdAt,
    };
  }
}

export const aiRunService = new AiRunService();
