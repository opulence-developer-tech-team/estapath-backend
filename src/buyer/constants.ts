import { CapturedVia } from "../buyerAttribution/enum";
import { BuyerSource, BuyerStage } from "./enum";

// Stages a person moves a buyer between by hand (Q32, confirmed for
// Phase 3 on 5 December 2026). Purchased is set by creating a sale, and
// Paying instalments and Fully paid follow the ledger (Phase 4).
export const MANUAL_STAGES: readonly BuyerStage[] = [
  BuyerStage.Enquiry,
  BuyerStage.Contacted,
  BuyerStage.Qualified,
  BuyerStage.InspectionScheduled,
  BuyerStage.InspectionCompleted,
  BuyerStage.Negotiation,
  BuyerStage.Lost,
];

export const SALE_STAGES: readonly BuyerStage[] = [BuyerStage.Purchased, BuyerStage.PayingInstalments, BuyerStage.FullyPaid];

// Sources a person can pick; import comes only from an import (Phase 5b).
export const MANUAL_SOURCES: readonly BuyerSource[] = Object.values(BuyerSource).filter((source) => source !== BuyerSource.Import);

export const BUYER_LIMITS = {
  name: 120,
  nextAction: 280,
  notes: 2000,
  interestNotes: 500,
  interestEstates: 10,
  city: 80,
  lostNote: 500,
  pageSize: 50,
  maxPageSize: 100,
  search: 60,
  noteBody: 5000,
  callNotes: 2000,
  callDurationSeconds: 86_400,
  optOutUndoReason: 300,
  // Half of what is stored: a number taken out of it can make it longer.
  pauseReason: 140,
} as const;

// How a person links a buyer to a campaign: chosen from the list, or found
// in a message they pasted (the other ways are automatic, later stages).
export const MANUAL_CAPTURES = [CapturedVia.Manual, CapturedVia.RefCodeInMessage];

// Why a stage went back: the group-day mark that moved it was undone (17 §B4).
export const MARK_UNDONE = "inspection_undone";
