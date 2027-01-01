import { SetupStep } from "./enum";

// The order "next" follows (19 §B). Importing comes last: it is offered
// beside the first payment before that.
export const SETUP_ORDER = [
  SetupStep.Company,
  SetupStep.Estate,
  SetupStep.Units,
  SetupStep.Plan,
  SetupStep.FirstPayment,
  SetupStep.Team,
  SetupStep.PropertyInfo,
  SetupStep.SalesAi,
  SetupStep.Campaign,
  SetupStep.ReceiptDetails,
  SetupStep.Password,
  SetupStep.Import,
];
export const REQUIRED_STEPS = [SetupStep.Company, SetupStep.Estate, SetupStep.Units, SetupStep.Plan];
export const SKIPPABLE_STEPS = SETUP_ORDER.filter((step) => !REQUIRED_STEPS.includes(step));

// After this long the checklist goes by itself, if the company could sell.
export const SETUP_DAYS = 30;
// A new company has a handful of estates; this bounds the read.
export const SETUP_ESTATES = 50;
