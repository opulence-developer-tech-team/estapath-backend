import { AuditAction } from "../auditEvent/enum";
import { FirstHourMoment } from "./enum";

// Looked for in the company's first days only, so the read stays small.
export const FIRST_HOUR_DAYS = 30;

// The line of the activity log that says each one happened.
export const FIRST_HOUR_ACTIONS: Record<FirstHourMoment, AuditAction> = {
  [FirstHourMoment.Estate]: AuditAction.EstateCreated,
  [FirstHourMoment.Plot]: AuditAction.UnitCreated,
  [FirstHourMoment.Plan]: AuditAction.PaymentPlanCreated,
  [FirstHourMoment.Payment]: AuditAction.PaymentRecorded,
  [FirstHourMoment.ImportedPayment]: AuditAction.ImportCompleted,
};
