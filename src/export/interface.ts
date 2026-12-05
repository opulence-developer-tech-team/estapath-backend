import { BuyerStage } from "../buyer/enum";

export interface IExportBuyersQuery {
  stage?: BuyerStage;
  search?: string;
  assignedUserId?: string;
  unassigned?: boolean;
  enquiredFrom?: Date;
}

// Payments by the date the buyer paid (calendar dates, both optional).
export interface IExportPaymentsQuery {
  from?: string;
  to?: string;
}
