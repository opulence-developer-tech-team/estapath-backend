import { BuyerStage } from "../buyer/enum";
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
  buyer: { id: string; name: string };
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
}
