import { LedgerEntryType } from "../ledgerEntry/enum";

// A calendar date with no time or zone (Q29): due dates, sale dates.
export const CALENDAR_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const LEDGER_LIMITS = {
  // 240 instalments plus the deposit (07 §5).
  instalmentsPerSchedule: 241,
  instalmentCount: 240,
  duplicates: 5,
  // A payment with the same buyer, amount, day and reference recorded this
  // recently is held back until the person confirms (A1, 14 December 2026).
  duplicateWarningHours: 24,
  expectedInstalments: 24,
  reason: 500,
  reference: 100,
  payoutReference: 100,
  senderName: 120,
  senderBank: 80,
} as const;

// Lots put money into a bucket (04 §2). credit_applied is both: a new lot on
// an instalment, and an adjustment of the credit lot it draws from.
export const INSTALMENT_LOTS: readonly LedgerEntryType[] = [LedgerEntryType.Allocation, LedgerEntryType.CreditApplied];
export const LOT_TYPES: readonly LedgerEntryType[] = [...INSTALMENT_LOTS, LedgerEntryType.CreditCreated];

// Adjustments that name the lot they take money out of (adjustsEntryId).
export const LOT_ADJUSTMENTS: readonly LedgerEntryType[] = [
  LedgerEntryType.CreditApplied,
  LedgerEntryType.AllocationReversed,
  LedgerEntryType.CreditReversed,
  LedgerEntryType.AllocationRefunded,
  LedgerEntryType.CreditRefunded,
  LedgerEntryType.AllocationReleased,
  LedgerEntryType.CreditReleased,
];

export const REVERSED_TYPES: readonly LedgerEntryType[] = [
  LedgerEntryType.AllocationReversed,
  LedgerEntryType.CreditReversed,
  LedgerEntryType.UnappliedReversed,
];

export const REFUNDED_TYPES: readonly LedgerEntryType[] = [
  LedgerEntryType.AllocationRefunded,
  LedgerEntryType.CreditRefunded,
  LedgerEntryType.UnappliedRefunded,
];

// Money held on the buyer, not a sale: no saleId and no adjustsEntryId.
export const UNAPPLIED_TYPES: readonly LedgerEntryType[] = [LedgerEntryType.UnappliedRefunded, LedgerEntryType.UnappliedReversed];
