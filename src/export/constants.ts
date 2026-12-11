import { BuyerSource, BuyerStage, LostReason } from "../buyer/enum";
import { PaymentMethod, PaymentStatus } from "../payment/enum";
import { SaleStatus } from "../sale/enum";

export const EXPORT_LIMITS = {
  // One file at most; past this, choose a stage or team member.
  maxRows: 20_000,
} as const;

// Excel reads UTF-8 (names such as Adébáyọ̀) only with the byte order mark.
export const UTF8_BOM = "﻿";
export const CSV_LINE_END = "\r\n";

// Cells starting with these are formulas to a spreadsheet (03 §5, OWASP
// "CSV injection"); such cells get a leading apostrophe.
export const FORMULA_START = /^[=+\-@\t\r]/;

// The export is read by people, so its words match the web app's.
export const STAGE_EXPORT_LABELS: Record<BuyerStage, string> = {
  [BuyerStage.Enquiry]: "Enquiry",
  [BuyerStage.Contacted]: "Contacted",
  [BuyerStage.Qualified]: "Qualified",
  [BuyerStage.InspectionScheduled]: "Inspection scheduled",
  [BuyerStage.InspectionCompleted]: "Inspection completed",
  [BuyerStage.Negotiation]: "Negotiation",
  [BuyerStage.Purchased]: "Purchased",
  [BuyerStage.PayingInstalments]: "Paying instalments",
  [BuyerStage.FullyPaid]: "Fully paid",
  [BuyerStage.Lost]: "Lost",
};

export const SOURCE_EXPORT_LABELS: Record<BuyerSource, string> = {
  [BuyerSource.WhatsApp]: "WhatsApp",
  [BuyerSource.Facebook]: "Facebook",
  [BuyerSource.Instagram]: "Instagram",
  [BuyerSource.TikTok]: "TikTok",
  [BuyerSource.X]: "X (Twitter)",
  [BuyerSource.Snapchat]: "Snapchat",
  [BuyerSource.PhoneCall]: "Phone call",
  [BuyerSource.Sms]: "SMS",
  [BuyerSource.Referral]: "Referral",
  [BuyerSource.Realtor]: "Realtor",
  [BuyerSource.WalkIn]: "Walk-in or site visit",
  [BuyerSource.Import]: "Import",
  [BuyerSource.Other]: "Other",
};

export const LOST_REASON_EXPORT_LABELS: Record<LostReason, string> = {
  [LostReason.Price]: "Price",
  [LostReason.Location]: "Location",
  [LostReason.WentElsewhere]: "Bought elsewhere",
  [LostReason.NoResponse]: "Stopped responding",
  [LostReason.NotReady]: "Not ready to buy",
  [LostReason.FraudFear]: "Worried about fraud or title",
  [LostReason.Other]: "Other",
};

export const BUYER_EXPORT_COLUMNS = [
  "Name",
  "Phone",
  "Stage",
  "Source",
  "Campaign",
  "Assigned to",
  "Next action",
  "Next action date",
  "Last contact",
  "Enquired",
  "Lost reason",
  "City",
  "Country",
  "Budget from",
  "Budget to",
  "Currency",
  "Looking for",
  "Sales automation",
  "Payment reminders",
  "Last changed",
] as const;

export const TOO_MANY_ROWS = `That's more than ${EXPORT_LIMITS.maxRows.toLocaleString("en")} buyers. Choose a stage or a team member to export fewer.`;
export const TOO_MANY_PAYMENTS = `That's more than ${EXPORT_LIMITS.maxRows.toLocaleString("en")} payments. Choose a shorter date range.`;
export const TOO_MANY_SALES = `That's more than ${EXPORT_LIMITS.maxRows.toLocaleString("en")} sales. Ask Estapath support for a full export.`;

// Rows are read in batches: names are looked up once per batch.
export const EXPORT_BATCH = 500;

export const PAYMENT_STATUS_EXPORT_LABELS: Record<PaymentStatus, string> = {
  [PaymentStatus.PendingVerification]: "Waiting to be verified",
  [PaymentStatus.Confirmed]: "Confirmed",
  [PaymentStatus.Rejected]: "Rejected",
  [PaymentStatus.PartReversed]: "Partly reversed",
  [PaymentStatus.Reversed]: "Reversed",
  [PaymentStatus.PartRefunded]: "Partly refunded",
  [PaymentStatus.Refunded]: "Refunded",
};

export const METHOD_EXPORT_LABELS: Record<PaymentMethod, string> = {
  [PaymentMethod.BankTransfer]: "Bank transfer",
  [PaymentMethod.Cash]: "Cash",
  [PaymentMethod.Pos]: "POS",
  [PaymentMethod.Cheque]: "Cheque",
  [PaymentMethod.Other]: "Other",
};

export const SALE_STATUS_EXPORT_LABELS: Record<SaleStatus, string> = {
  [SaleStatus.OnTrack]: "On track",
  [SaleStatus.Overdue]: "Overdue",
  [SaleStatus.FullyPaid]: "Fully paid",
  [SaleStatus.Cancelled]: "Cancelled",
};

export const PAYMENT_EXPORT_COLUMNS = [
  "Paid on",
  "Amount",
  "Currency",
  "Status",
  "Method",
  "Reference",
  "Buyer",
  "Unit",
  "Sender name",
  "Sender bank",
  "On instalments",
  "Credit on sale",
  "Held on buyer",
  "Reversed",
  "Refunded",
  "Possible duplicate",
  "Recorded by",
  "Recorded at",
] as const;

export const SALE_EXPORT_COLUMNS = [
  "Buyer",
  "Phone",
  "Unit",
  "Unit details",
  "Estate",
  "Assigned to",
  "Sale date",
  "Plan",
  "Currency",
  "Price",
  "Status",
  "Paid",
  "Balance",
  "Overdue",
  "Overdue since",
  "Days overdue",
  "Next due date",
  "Next due amount",
  "Credit",
  "Reversed",
  "Refunded",
  "Cancelled on",
  "Cancel reason",
] as const;

export const ANONYMISED_EXPORT_LABEL = "Removed on request";
