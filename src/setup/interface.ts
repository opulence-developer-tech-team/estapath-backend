import { SetupStep, SetupStepState } from "./enum";

export interface ISetupStep {
  step: SetupStep;
  state: SetupStepState;
}

export interface ISetupEstate {
  id: string;
  name: string;
  // One of its plots' prices, so the plan step can say what a plan means.
  examplePriceMinor: number | null;
}

// Where the first payment stands: no buyer, a buyer without a sale, or a
// sale without a payment (19 §B, correction 9).
export interface IFirstPaymentAt {
  buyer: { id: string; name: string } | null;
  sale: { id: string; buyerId: string } | null;
}

export interface ISetup {
  finished: boolean;
  steps: ISetupStep[];
  next: SetupStep | null;
  // Every step is done or skipped: "You're all set", once.
  allSet: boolean;
  // The estate setup goes on with.
  estate: ISetupEstate | null;
  // null once a payment exists, recorded or imported.
  firstPayment: IFirstPaymentAt | null;
}

export interface IChangeSetupInput {
  step?: SetupStep;
  skipped?: boolean;
  close?: boolean;
}
