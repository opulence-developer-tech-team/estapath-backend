import { Types } from "mongoose";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { auditEventService } from "../auditEvent/service";
import { IOrganization } from "../organization/interface";
import { User } from "../user/entity";
import { AppError, isDuplicateKeyError } from "../utils/error";
import { transactionUtil } from "../utils/transaction";
import { zonedTime } from "../utils/zonedTime";
import { EARLIEST_MONTH, MONEY_FIELDS } from "./constants";
import { MetricBaseline } from "./entity";
import { BaselineField } from "./enum";
import { BaselineMetrics, IBaselines, IMetricBaseline, IPublicBaseline, ISaveBaselineInput } from "./interface";

type Company = Pick<IOrganization, "timezone" | "currency" | "createdAt">;

const CHANGED = "Someone else changed these figures while you were typing. Reload to see theirs.";

const monthBefore = (month: string) => {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 2, 1)).toISOString().slice(0, 7);
};
const monthName = (month: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
// A field that isn't known isn't kept at all, so it can't be read as 0.
const known = (metrics: ISaveBaselineInput["metrics"] | BaselineMetrics) =>
  Object.fromEntries(Object.values(BaselineField).flatMap((field) => (typeof metrics[field] === "number" ? [[field, metrics[field]]] : []))) as BaselineMetrics;

// Money typed in another currency than today's isn't known in this one, so it
// is left out.
const knownIn = (currency: string, row: Pick<IMetricBaseline, "metrics" | "currency">) => {
  const metrics = known(row.metrics);
  if (row.currency !== currency) for (const field of MONEY_FIELDS) delete metrics[field];
  return metrics;
};

// For the activity log: null says "nothing was known"; an empty object would
// be dropped, and say nothing.
const logged = (metrics: BaselineMetrics) => (Object.keys(metrics).length ? metrics : null);

// What the company typed for the months before Estapath (16 §9).
class MetricBaselineService {
  // Estapath measured a month if the company was here on its first day. One
  // month never has two answers, so those can't be typed.
  private firstMeasured(company: Company) {
    const start = zonedTime.calendarDate(company.createdAt, company.timezone);
    const month = start.slice(0, 7);
    if (start.endsWith("-01")) return month;
    const [year, number] = month.split("-").map(Number);
    return new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 7);
  }

  private lastMonth(company: Company, now: Date) {
    const finished = monthBefore(zonedTime.calendarDate(now, company.timezone).slice(0, 7));
    const unmeasured = monthBefore(this.firstMeasured(company));
    return finished < unmeasured ? finished : unmeasured;
  }

  private toPublic(company: Company, row: Pick<IMetricBaseline, "month" | "metrics" | "currency" | "version" | "updatedAt">): IPublicBaseline {
    return { month: row.month, metrics: knownIn(company.currency, row), version: row.version, updatedAt: row.updatedAt };
  }

  private async member(userId?: string | null) {
    if (!userId) return null;
    if (!(await User.exists({ _id: userId }))) throw new AppError(404, "Team member not found.");
    return new Types.ObjectId(userId);
  }

  public async list(company: Company, userId?: string, now = new Date()): Promise<IBaselines> {
    const person = await this.member(userId);
    const baselines = await MetricBaseline.find({ userId: person }).sort({ month: -1 }).lean<IMetricBaseline[]>();
    return { currency: company.currency, lastMonth: this.lastMonth(company, now), baselines: baselines.map((row) => this.toPublic(company, row)) };
  }

  // One month's figures to compare with.
  public async forMonth(company: Company, userId: string | null, month: string): Promise<BaselineMetrics | undefined> {
    const row = await MetricBaseline.findOne({ userId: userId && new Types.ObjectId(userId), month }).lean<IMetricBaseline>();
    if (!row) return undefined;
    const metrics = knownIn(company.currency, row);
    return Object.keys(metrics).length ? metrics : undefined;
  }

  // Replaces the month's figures with these: a field left empty is no longer
  // known. The old and the new go to the activity log with the change.
  public async save(company: Company, enteredBy: Types.ObjectId, month: string, input: ISaveBaselineInput, now = new Date()): Promise<IPublicBaseline> {
    if (month < EARLIEST_MONTH) throw new AppError(400, "The month can't be before January 2000.");
    if (month >= zonedTime.calendarDate(now, company.timezone).slice(0, 7)) throw new AppError(400, "Choose a month that has finished.");
    if (month > this.lastMonth(company, now)) throw new AppError(400, `Estapath already has ${monthName(month)}.`);
    const userId = await this.member(input.userId);
    const metrics = known(input.metrics);

    try {
      return await transactionUtil.run(async (session) => {
        const before = await MetricBaseline.findOne({ userId, month }).session(session).lean<IMetricBaseline>();
        if ((before?.version ?? 0) !== input.version) throw new AppError(409, CHANGED);
        const change = { metrics, currency: company.currency, enteredBy, version: input.version + 1 };
        const saved = before
          ? await MetricBaseline.findOneAndUpdate({ _id: before._id, version: input.version }, { $set: change }, { returnDocument: "after", session }).lean<IMetricBaseline>()
          : (await MetricBaseline.create([{ userId, month, ...change }], { session }))[0];
        if (!saved) throw new AppError(409, CHANGED);
        await auditEventService.record(
          { action: AuditAction.MetricBaselineSaved, entity: AuditEntity.MetricBaseline, entityId: saved._id, details: { month, ...(userId && { userId: String(userId) }), currency: company.currency, ...(before && before.currency !== company.currency && { fromCurrency: before.currency }), from: logged(known(before?.metrics ?? {})), to: logged(metrics) } },
          session
        );
        return this.toPublic(company, saved);
      });
    } catch (error) {
      // Two people typed the same month for the first time at once.
      if (isDuplicateKeyError(error)) throw new AppError(409, CHANGED);
      throw error;
    }
  }
}

export const metricBaselineService = new MetricBaselineService();
