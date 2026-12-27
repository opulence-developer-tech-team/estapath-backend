import { BaselineField } from "./enum";

export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const EARLIEST_MONTH = "2000-01";
// Room for any real company; a slip of the keyboard is still refused.
export const BASELINE_MAX_COUNT = 1_000_000;
export const BASELINE_MAX_MINUTES = 527_040; // 366 days

export const MONEY_FIELDS: readonly BaselineField[] = [BaselineField.Outstanding, BaselineField.Overdue, BaselineField.Collections];
