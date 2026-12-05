import { BuyerStage } from "../buyer/enum";

export interface IExportBuyersQuery {
  stage?: BuyerStage;
  search?: string;
  assignedUserId?: string;
  unassigned?: boolean;
  enquiredFrom?: Date;
}
