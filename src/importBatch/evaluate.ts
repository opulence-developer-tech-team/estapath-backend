import { Types } from "mongoose";
import { DateOrder, DecisionBy, ImportConfidence, ImportField, ImportIssue, ImportRowDecision, ImportSkipReason, ImportSourceKind } from "./enum";
import { IImportBatch, IImportCounts } from "./interface";
import { importRows, PlanRef } from "./rows";
import { importConvert } from "./convert";
import { ImportRow } from "../importRow/entity";
import { IImportRow, IImportRowValues } from "../importRow/interface";
import { Buyer } from "../buyer/entity";
import { Unit } from "../unit/entity";
import { Sale } from "../sale/entity";
import { UnitStatus, UnitType } from "../unit/enum";
import { PaymentPlan } from "../paymentPlan/entity";
import { scheduleGenerator } from "../ledger/schedule";
import { zonedTime } from "../utils/zonedTime";

export interface IPlannedPayment {
  rowId: Types.ObjectId;
  rowNumber: number;
  ref: string;
  amountMinor: number;
  paidOn: string;
  reference?: string;
  verified: boolean;
}

export interface IPlannedSale {
  key: string;
  unitLabel: string;
  existingUnitId?: Types.ObjectId;
  template?: { type: UnitType; size: { value: number; unit: string } };
  priceMinor: number;
  plan: PlanRef;
  saleDate: string;
  firstDueDate: string;
  rowIds: Types.ObjectId[];
  firstRow: { number: number; ref: string };
  payments: IPlannedPayment[];
}

export interface IPlannedBuyer {
  key: string;
  name: string;
  phoneE164?: string;
  email?: string;
  existingBuyerId?: Types.ObjectId;
  firstRow: { id: Types.ObjectId; number: number; ref: string };
  rowIds: Types.ObjectId[];
  sales: IPlannedSale[];
}

export interface IEvaluation {
  rows: IImportRow[];
  buyers: IPlannedBuyer[];
  counts: IImportCounts;
}

interface ISaleDraft {
  key: string;
  buyerKey: string;
  unitLabel: string;
  rows: IImportRow[];
}

const same = (a: unknown, b: unknown) => String(a) === String(b);

// $set what has a value, $unset what is now empty.
const setOrUnset = (fields: Record<string, unknown>) => {
  const $set: Record<string, unknown> = {};
  const $unset: Record<string, 1> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined) $unset[name] = 1;
    else $set[name] = value;
  }
  return Object.keys($unset).length ? { $set, $unset } : { $set };
};
type Values = IImportRowValues & { negative: boolean };

/**
 * Every rule of 09 §5 and §7.1 over the whole batch at once: the buyer
 * carried down from the row above, sales put together from their rows and
 * the table of plots, plans and units looked up on the estate, duplicates in
 * the file and against Estapath, and each row's confidence and decision.
 * Run after reading, after every edit and before the dry run and the import,
 * so what is imported is always what the rules say now.
 */
class ImportEvaluator {
  public async evaluate(batch: IImportBatch, timezone: string, options: { save: boolean } = { save: true }): Promise<IEvaluation> {
    const rows = await ImportRow.find({ batchId: batch._id }).sort({ number: 1 });
    const today = zonedTime.calendarDate(new Date(), timezone);
    const values = new Map<string, Values>();
    const valuesOf = (row: IImportRow) => values.get(String(row._id)) as Values;

    // 1. Each row's own values, the issues it has on its own, and carrying
    // the buyer (and plot) down within a table or page.
    let previous = null as { group: string; row: IImportRow; values: Values } | null;
    for (const row of rows) {
      row.issues = [];
      row.inheritedFrom = undefined;
      const own = importRows.ownValues(row);
      values.set(String(row._id), own);
      if (row.skipReason && row.skipReason !== ImportSkipReason.Person && row.skipReason !== ImportSkipReason.Duplicate) continue;

      const group = batch.kind === ImportSourceKind.Sheet ? `block:${row.block}` : `page:${row.page}`;
      const hasMoneyOrUnit = own.amountMinor !== undefined || own.unitLabel !== undefined || importRows.unreadable(row, ImportField.Amount);
      // The same buyer as the row above: nothing names them (merged cells,
      // ditto marks), or the same name with no other phone.
      const above = previous?.group === group ? previous : null;
      const sameName = Boolean(own.buyerName && above?.values.buyerName && importRows.nameKey(own.buyerName) === importRows.nameKey(above.values.buyerName));
      const unnamed = !own.buyerName && !own.phoneE164 && Boolean(above?.values.buyerName || above?.values.phoneE164);
      if (above && hasMoneyOrUnit && (unnamed || (sameName && (!own.phoneE164 || own.phoneE164 === above.values.phoneE164)))) {
        const before = JSON.stringify([own.buyerName, own.phoneE164, own.unitLabel]);
        own.buyerName ??= above.values.buyerName;
        own.phoneE164 ??= above.values.phoneE164;
        own.email ??= above.values.email;
        // A payment, or one whose amount couldn't be read ("??"), is on the
        // plot above; otherwise the rows after an unreadable one lose it.
        const payment = own.amountMinor !== undefined || importRows.unreadable(row, ImportField.Amount);
        if (!own.unitLabel && payment) own.unitLabel = above.values.unitLabel;
        if (JSON.stringify([own.buyerName, own.phoneE164, own.unitLabel]) !== before) row.inheritedFrom = above.row.number;
      }
      if (own.buyerName || own.phoneE164) previous = { group, row, values: own };

      if (own.negative || (own.notes && importConvert.needsPerson(own.notes))) {
        row.issues.push(importRows.issue(ImportIssue.NeedsPerson, "A refund, reversal or plan change from before Estapath: record it by hand after the import."));
      }
      if (importRows.unreadable(row, ImportField.Amount)) row.issues.push(importRows.issue(ImportIssue.UnreadableAmount));
      if (importRows.unreadable(row, ImportField.Price)) row.issues.push(importRows.issue(ImportIssue.UnreadableAmount, "The price couldn't be read."));
      if (importRows.unreadable(row, ImportField.PaymentDate) || importRows.unreadable(row, ImportField.SaleDate)) row.issues.push(importRows.issue(ImportIssue.UnreadableDate));
      if (importRows.unreadable(row, ImportField.Phone)) row.issues.push(importRows.issue(ImportIssue.InvalidPhone));
      if (row.fields.some((field) => field.ambiguous && field.value !== undefined)) {
        row.issues.push(importRows.issue(ImportIssue.AmbiguousDate, `Read ${batch.dateOrder === DateOrder.DayFirst ? "day first" : "month first"}; change it if that's wrong.`));
      }
      for (const date of [own.paymentDate, own.saleDate]) {
        if (date && date > today) row.issues.push(importRows.issue(ImportIssue.FutureDate, `${date} is after today.`));
      }
      if (importRows.lowConfidence(row)) row.issues.push(importRows.issue(ImportIssue.LowConfidence));
    }

    const live = rows.filter((row) => !row.skipReason || row.skipReason === ImportSkipReason.Person || row.skipReason === ImportSkipReason.Duplicate);
    const personSkipped = (row: IImportRow) => row.decision === ImportRowDecision.Skip && row.decidedBy === DecisionBy.Person;

    // 2. The table of plots (rows with a plot and no buyer or money) gives
    // each plot's price, plan and sale date.
    const termsByUnit = new Map<string, IImportRow[]>();
    const records: IImportRow[] = [];
    for (const row of live) {
      const own = valuesOf(row);
      const isTerms = !own.buyerName && !own.phoneE164 && own.amountMinor === undefined && own.unitLabel !== undefined && !importRows.unreadable(row, ImportField.Amount);
      if (isTerms) {
        const key = importRows.unitKey(own.unitLabel as string);
        termsByUnit.set(key, [...(termsByUnit.get(key) ?? []), row]);
      } else if (own.buyerName || own.phoneE164 || own.amountMinor !== undefined || own.unitLabel !== undefined || row.issues.length) {
        records.push(row);
      } else {
        row.skipReason ??= ImportSkipReason.NotARecord;
      }
    }

    // 3. What Estapath already has: buyers by phone, the estate's units and plans.
    const phones = [...new Set(records.map((row) => valuesOf(row).phoneE164).filter(Boolean) as string[])];
    // This batch's own records (an import resumed after it stopped part-way)
    // are not "already in Estapath": its buyers aren't matches, the plots it
    // made don't exist yet for it, and the plots it sold are still free to it.
    const [existingBuyers, allUnits, plans, ownSaleIds] = await Promise.all([
      phones.length ? Buyer.find({ phoneE164: { $in: phones }, importBatchId: { $ne: batch._id } }).select("name phoneE164").lean() : Promise.resolve([]),
      Unit.find({ estateId: batch.estateId }).select("label status priceMinor type size currentSaleId importBatchId").lean(),
      PaymentPlan.find({ estateId: batch.estateId, isActive: true }).select("name instalmentCount").lean(),
      Sale.find({ importBatchId: batch._id }).distinct("_id"),
    ]);
    const ownSales = new Set(ownSaleIds.map(String));
    const units = allUnits
      .filter((unit) => String(unit.importBatchId ?? "") !== String(batch._id))
      .map((unit) => (unit.currentSaleId && ownSales.has(String(unit.currentSaleId)) ? { ...unit, status: UnitStatus.Available, currentSaleId: undefined } : unit));
    const buyerByPhone = new Map(existingBuyers.map((buyer) => [buyer.phoneE164 as string, buyer]));
    const unitByLabel = new Map(units.map((unit) => [importRows.unitKey(unit.label), unit]));
    const template = this.template(units);

    // 4. Buyers and sales. A name written without its phone on some rows
    // is the buyer with that name and a phone elsewhere in the file.
    const phoneByName = new Map<string, string>();
    for (const row of records) {
      const own = valuesOf(row);
      if (own.buyerName && own.phoneE164 && !phoneByName.has(importRows.nameKey(own.buyerName))) phoneByName.set(importRows.nameKey(own.buyerName), own.phoneE164);
    }
    const buyers = new Map<string, { key: string; name?: string; phoneE164?: string; email?: string; rows: IImportRow[] }>();
    const sales = new Map<string, ISaleDraft>();
    const namesByPhone = new Map<string, Set<string>>();
    for (const row of records) {
      const own = valuesOf(row);
      if (!own.buyerName && !own.phoneE164) {
        if (own.amountMinor !== undefined || own.unitLabel !== undefined) row.issues.push(importRows.issue(ImportIssue.MissingBuyer));
        continue;
      }
      const buyerKey = own.phoneE164 ?? phoneByName.get(importRows.nameKey(own.buyerName as string)) ?? `name:${importRows.nameKey(own.buyerName as string)}`;
      row.buyerKey = buyerKey;
      const buyer = buyers.get(buyerKey) ?? { key: buyerKey, rows: [] };
      buyer.name ??= own.buyerName;
      buyer.phoneE164 ??= own.phoneE164;
      buyer.email ??= own.email;
      buyer.rows.push(row);
      buyers.set(buyerKey, buyer);
      if (own.phoneE164 && own.buyerName) namesByPhone.set(own.phoneE164, new Set([...(namesByPhone.get(own.phoneE164) ?? []), importRows.nameKey(own.buyerName)]));

      if (own.amountMinor !== undefined && !own.unitLabel) row.issues.push(importRows.issue(ImportIssue.MissingUnit, "Which plot is this payment for?"));
      if (!own.unitLabel) continue;
      const saleKey = `${buyerKey}|${importRows.unitKey(own.unitLabel)}`;
      row.saleKey = saleKey;
      const sale = sales.get(saleKey) ?? { key: saleKey, buyerKey, unitLabel: own.unitLabel, rows: [] };
      sale.rows.push(row);
      sales.set(saleKey, sale);
    }

    // Duplicates by phone: an existing buyer, or one phone with two names.
    for (const buyer of buyers.values()) {
      const first = buyer.rows[0];
      if (!buyer.name) first.issues.push(importRows.issue(ImportIssue.MissingBuyer, "This phone number has no name."));
      const existing = buyer.phoneE164 ? buyerByPhone.get(buyer.phoneE164) : undefined;
      if (existing) {
        first.issues.push(importRows.issue(ImportIssue.PhoneMatchesExistingBuyer, `Matches ${existing.name}: the import adds to that buyer.`));
        if (buyer.name && importRows.nameKey(existing.name) !== importRows.nameKey(buyer.name)) first.issues.push(importRows.issue(ImportIssue.NameDiffersForPhone, `Estapath has ${existing.name} on this number.`));
      }
      if (buyer.phoneE164 && (namesByPhone.get(buyer.phoneE164)?.size ?? 0) > 1) first.issues.push(importRows.issue(ImportIssue.NameDiffersForPhone, "The file has two names on this number."));
    }

    // Each sale's details, from its rows and the table of plots.
    const planned = new Map<string, IPlannedSale>();
    const unitTaken = new Map<string, string>();
    for (const sale of sales.values()) {
      const unitKey = importRows.unitKey(sale.unitLabel);
      const sources = [...(termsByUnit.get(unitKey) ?? []).filter((row) => !personSkipped(row)), ...sale.rows];
      const pick = <K extends keyof IImportRowValues>(key: K) => {
        const found = [...new Set(sources.map((row) => valuesOf(row)[key]).filter((value) => value !== undefined && value !== ""))];
        return { value: found[0] as IImportRowValues[K] | undefined, conflict: found.length > 1 };
      };
      const price = pick("priceMinor");
      const plan = pick("planName");
      const saleDate = pick("saleDate");
      const block = (issue: ImportIssue, detail?: string) => sale.rows.forEach((row) => row.issues.push(importRows.issue(issue, detail)));
      if (price.conflict || plan.conflict || saleDate.conflict) block(ImportIssue.ConflictingSaleDetails, `Plot ${sale.unitLabel} has two different ${price.conflict ? "prices" : plan.conflict ? "plans" : "sale dates"} in the file.`);

      const unit = unitByLabel.get(unitKey);
      const priceMinor = price.value ?? unit?.priceMinor;
      if (!priceMinor) block(ImportIssue.MissingPrice, `No price for plot ${sale.unitLabel}.`);
      if (!saleDate.value) block(ImportIssue.MissingSaleDate, `No sale date for plot ${sale.unitLabel}.`);
      if (unit && unit.status !== UnitStatus.Available) block(ImportIssue.UnitAlreadySold, `Plot ${unit.label} is already sold in Estapath.`);
      if (!unit && !template) block(ImportIssue.MissingUnit, `Plot ${sale.unitLabel} isn't on this estate yet, and the estate has no unit to copy its type and size from. Add one unit to the estate first.`);
      const otherBuyer = unitTaken.get(unitKey);
      if (otherBuyer && otherBuyer !== sale.buyerKey) block(ImportIssue.UnitAlreadySold, `Plot ${sale.unitLabel} is sold to someone else earlier in the file.`);
      unitTaken.set(unitKey, sale.buyerKey);

      const planRef = this.plan(batch, plans, plan.value);
      if (!planRef) block(ImportIssue.PlanUnknown, plan.value ? `"${plan.value}" isn't a plan on this estate. Choose a plan or enter its terms.` : "No plan given. Choose a plan or enter its terms.");

      if (priceMinor && saleDate.value && planRef) {
        planned.set(sale.key, {
          key: sale.key,
          unitLabel: unit?.label ?? sale.unitLabel,
          existingUnitId: unit?._id,
          template: unit ? undefined : template,
          priceMinor,
          plan: planRef,
          saleDate: saleDate.value,
          firstDueDate: planRef.instalmentCount > 0 ? scheduleGenerator.addMonths(saleDate.value, 1) : saleDate.value,
          rowIds: sale.rows.map((row) => row._id),
          firstRow: { number: sale.rows[0].number, ref: sale.rows[0].ref },
          payments: [],
        });
      }
    }

    // 5. Payments: a date, no duplicates, not more than the price.
    const seen = new Map<string, number>();
    for (const row of records) {
      const own = valuesOf(row);
      if (own.amountMinor === undefined || !row.buyerKey) continue;
      if (!own.paymentDate && !row.issues.some((issue) => issue.issue === ImportIssue.UnreadableDate)) row.issues.push(importRows.issue(ImportIssue.UnreadableDate, "This payment has no date."));
      const byDay = `${row.buyerKey}|${own.amountMinor}|${own.paymentDate}`;
      const byRef = own.reference ? `${row.buyerKey}|ref|${own.reference.toLowerCase()}` : null;
      const earlier = seen.get(byDay) ?? (byRef ? seen.get(byRef) : undefined);
      if (earlier !== undefined) row.issues.push(importRows.issue(ImportIssue.DuplicatePayment, `Same as row ${earlier}.`));
      else {
        seen.set(byDay, row.number);
        if (byRef) seen.set(byRef, row.number);
      }
    }

    // 6. Confidence and decisions, then the plan of what would be imported.
    for (const row of rows) importRows.settle(row);
    for (const sale of sales.values()) {
      const target = planned.get(sale.key);
      if (!target) continue;
      let paid = 0;
      for (const row of sale.rows) {
        const own = valuesOf(row);
        if (row.decision !== ImportRowDecision.Import || own.amountMinor === undefined || !own.paymentDate) continue;
        paid += own.amountMinor;
        target.payments.push({ rowId: row._id, rowNumber: row.number, ref: row.ref, amountMinor: own.amountMinor, paidOn: own.paymentDate, reference: own.reference, verified: row.verified });
        if (paid > target.priceMinor) {
          row.issues.push(importRows.issue(ImportIssue.PaidMoreThanPrice, "Payments add up to more than the price: the extra becomes credit."));
          importRows.settle(row);
        }
      }
    }

    const plannedBuyers: IPlannedBuyer[] = [];
    for (const buyer of buyers.values()) {
      const kept = buyer.rows.filter((row) => row.decision === ImportRowDecision.Import);
      if (!kept.length || !buyer.name) continue;
      const buyerSales = [...new Set(kept.map((row) => row.saleKey).filter(Boolean) as string[])].map((key) => planned.get(key)).filter(Boolean) as IPlannedSale[];
      // A buyer whose sale is blocked waits with it.
      if (kept.some((row) => row.saleKey && !planned.has(row.saleKey))) continue;
      const existing = buyer.phoneE164 ? buyerByPhone.get(buyer.phoneE164) : undefined;
      plannedBuyers.push({
        key: buyer.key,
        name: buyer.name,
        phoneE164: buyer.phoneE164,
        email: buyer.email,
        existingBuyerId: existing?._id,
        firstRow: { id: kept[0]._id, number: kept[0].number, ref: kept[0].ref },
        rowIds: kept.map((row) => row._id),
        sales: buyerSales.map((sale) => ({ ...sale, payments: sale.payments.sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.rowNumber - b.rowNumber) })),
      });
    }

    for (const row of rows) row.values = valuesOf(row) ? this.stored(valuesOf(row)) : {};
    const counts = this.counts(rows);
    if (options.save) await this.save(rows);
    return { rows, buyers: plannedBuyers, counts };
  }

  private stored(values: Values): IImportRowValues {
    const { negative: _negative, ...rest } = values;
    return rest;
  }

  // The answer for a plan name: the reviewer's choice, else the estate's plan
  // with that name (D3: never a plan made behind the Owner's back).
  private plan(batch: IImportBatch, plans: { _id: Types.ObjectId; name: string; instalmentCount: number }[], name: string | undefined): PlanRef | null {
    const choice = importRows.planChoice(batch.planChoices, name ?? "");
    if (choice?.paymentPlanId) {
      const plan = plans.find((row) => same(row._id, choice.paymentPlanId));
      return plan ? { paymentPlanId: plan._id, name: plan.name, instalmentCount: plan.instalmentCount } : null;
    }
    if (choice?.terms) return { terms: choice.terms, name: choice.terms.name, instalmentCount: choice.terms.instalmentCount };
    if (!name) return null;
    const plan = plans.find((row) => importRows.planKey(row.name) === importRows.planKey(name));
    return plan ? { paymentPlanId: plan._id, name: plan.name, instalmentCount: plan.instalmentCount } : null;
  }

  // A new plot copies the type and size most of the estate's units have.
  private template(units: { type: UnitType; size: { value: number; unit: string } }[]) {
    const counts = new Map<string, { count: number; type: UnitType; size: { value: number; unit: string } }>();
    for (const unit of units) {
      const key = `${unit.type}|${unit.size.value}|${unit.size.unit}`;
      const entry = counts.get(key) ?? { count: 0, type: unit.type, size: { value: unit.size.value, unit: unit.size.unit } };
      entry.count += 1;
      counts.set(key, entry);
    }
    const best = [...counts.values()].sort((a, b) => b.count - a.count)[0];
    return best ? { type: best.type, size: best.size } : undefined;
  }

  public counts(rows: IImportRow[]): IImportCounts {
    const records = rows.filter((row) => !row.skipReason || row.skipReason === ImportSkipReason.Person || row.skipReason === ImportSkipReason.Duplicate);
    const toImport = rows.filter((row) => row.decision === ImportRowDecision.Import);
    return {
      rows: rows.length,
      records: records.length,
      toImport: toImport.length,
      skipped: rows.length - toImport.length,
      high: records.filter((row) => row.confidence === ImportConfidence.High).length,
      check: records.filter((row) => row.confidence === ImportConfidence.Check).length,
      low: records.filter((row) => row.confidence === ImportConfidence.Low).length,
      blocking: records.filter((row) => row.issues.some((issue) => issue.blocking)).length,
      verified: toImport.filter((row) => row.verified && row.values.amountMinor !== undefined).length,
    };
  }

  private async save(rows: IImportRow[]) {
    const changed = rows.filter((row) => row.isModified());
    if (!changed.length) return;
    await ImportRow.bulkWrite(
      changed.map((row) => ({
        updateOne: {
          filter: { _id: row._id },
          update: setOrUnset({
            issues: row.issues,
            values: row.values,
            confidence: row.confidence,
            decision: row.decision,
            buyerKey: row.buyerKey,
            saleKey: row.saleKey,
            inheritedFrom: row.inheritedFrom,
            skipReason: row.skipReason,
          }),
        },
      }))
    );
  }
}

export const importEvaluator = new ImportEvaluator();
