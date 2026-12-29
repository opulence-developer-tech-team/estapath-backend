import { IBuyerRef } from "../buyer/interface";
import { BuyerStage } from "../buyer/enum";
import { IFoundReceipt } from "../issuedReceipt/interface";
import { PaymentStatus } from "../payment/enum";

export interface ISearchQuery {
  q: string;
}

export interface ISearchBuyer {
  id: string;
  name: string;
  phoneE164?: string;
  stage: BuyerStage;
}

export interface ISearchSale {
  id: string;
  unitLabel: string;
  isActive: boolean;
  buyer: IBuyerRef;
}

export interface ISearchPayment {
  id: string;
  amountMinor: number;
  currency: string;
  paidAt: Date;
  reference?: string;
  senderName?: string;
  status: PaymentStatus;
}

export interface ISearchResults {
  buyers: ISearchBuyer[];
  sales: ISearchSale[];
  payments: ISearchPayment[];
  receipts: IFoundReceipt[];
  // Something to say about what was typed: a receipt's number with one digit wrong.
  note?: string;
}
