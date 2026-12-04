export enum DepositType {
  Fixed = "fixed",
  Percent = "percent",
}

export enum InstalmentAmountRule {
  FixedAmount = "fixed_amount",
  EqualSplit = "equal_split",
}

// Monthly only for now; others come through market config later (07 §3).
export enum PlanFrequency {
  Monthly = "monthly",
}
