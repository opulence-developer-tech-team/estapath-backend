import { BuyerSource, BuyerStage, LostReason } from "../buyer/enum";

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
