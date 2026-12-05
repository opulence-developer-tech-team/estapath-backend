import { DepositType, InstalmentAmountRule, PlanFrequency } from "../paymentPlan/enum";
import { InfrastructureStatus, TitleDocumentStatus, Weekday } from "../propertyInfo/enum";
import { UnitType } from "../unit/enum";
import { ISeedEstate } from "./interface";

const NAIRA = 100; // kobo per naira

export const plots = (prefix: string, from: number, to: number, sqm: number, naira: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => ({
    label: `${prefix}-${from + index}`,
    type: UnitType.Plot,
    size: { value: sqm, unit: "sqm" },
    priceMinor: naira * NAIRA,
  }));

const EMPTY_INSPECTION = { days: [], videoAvailable: false };

// Demo Estates Ltd's estates (spec §11): two with approved information,
// one with a draft only. Prices are whole kobo.
export const SEED_ESTATES: ISeedEstate[] = [
  {
    estate: {
      name: "Palm Grove Estate",
      location: { region: "Lagos", city: "Ibeju-Lekki", area: "Eleko", address: "Off Lekki-Epe Expressway, by Eleko junction" },
      description: "Dry land, 5 minutes from the expressway. Phase 1 of 3.",
    },
    units: [...plots("A", 1, 8, 500, 15_000_000), ...plots("B", 1, 4, 648, 18_500_000)],
    plans: [
      { name: "Outright", depositType: DepositType.Percent, depositBasisPoints: 10_000, instalmentCount: 0, instalmentAmountRule: InstalmentAmountRule.EqualSplit, frequency: PlanFrequency.Monthly },
      { name: "12 months", depositType: DepositType.Percent, depositBasisPoints: 3000, instalmentCount: 12, instalmentAmountRule: InstalmentAmountRule.EqualSplit, frequency: PlanFrequency.Monthly },
      {
        name: "24 months",
        depositType: DepositType.Fixed,
        depositMinor: 3_000_000 * NAIRA,
        instalmentCount: 24,
        instalmentAmountRule: InstalmentAmountRule.FixedAmount,
        instalmentAmountMinor: 550_000 * NAIRA,
        frequency: PlanFrequency.Monthly,
      },
    ],
    info: {
      prices: [
        { unitType: UnitType.Plot, sizeLabel: "500 sqm", priceMinor: 15_000_000 * NAIRA, note: "Rows A" },
        { unitType: UnitType.Plot, sizeLabel: "648 sqm", priceMinor: 18_500_000 * NAIRA, note: "Rows B, corner pieces" },
      ],
      paymentPlans: [
        { planName: "Outright", summary: "Pay the full price at once" },
        { planName: "12 months", summary: "30% deposit, then 12 equal monthly instalments" },
        { planName: "24 months", summary: "₦3,000,000 deposit, then 24 monthly instalments of ₦550,000" },
      ],
      titleDocuments: [
        { type: "c_of_o", status: TitleDocumentStatus.Obtained, note: "Global C of O for the estate" },
        { type: "registered_survey", status: TitleDocumentStatus.Obtained },
        { type: "deed_of_assignment", status: TitleDocumentStatus.InProgress, note: "Issued to each buyer after full payment" },
      ],
      infrastructure: [
        { item: "Perimeter fence and gate", status: InfrastructureStatus.Done },
        { item: "Internal roads", status: InfrastructureStatus.InProgress, note: "Phase 1 roads graded" },
        { item: "Electricity", status: InfrastructureStatus.Planned },
      ],
      inspection: { days: [Weekday.Saturday, Weekday.Sunday], times: "10am to 3pm", meetingPoint: "Eleko junction filling station", videoAvailable: true },
      approvedOffers: [{ code: "OUTRIGHT5", description: "5% off for outright payment" }],
      faqs: [
        { question: "Is the land dry?", answer: "Yes. The whole of Phase 1 is dry land; no sand-filling needed." },
        { question: "When can I build?", answer: "As soon as you have paid in full and the plot is allocated to you." },
      ],
      locationDescription: "5 minutes from the Lekki-Epe Expressway at Eleko junction; about 20 minutes to the Lekki Free Trade Zone.",
    },
    approve: true,
  },
  {
    estate: {
      name: "Cedar Court",
      location: { region: "Federal Capital Territory", city: "Abuja", area: "Lugbe", address: "Airport Road, after the Lugbe flyover" },
      description: "Terraced houses, finished to carcass or completed.",
    },
    units: [1, 2, 3, 4, 5, 6].map((n) => ({
      label: `T-${n}`,
      type: UnitType.House,
      size: { value: 1, unit: "plot" },
      priceMinor: (n <= 4 ? 85_000_000 : 92_000_000) * NAIRA,
    })),
    plans: [
      { name: "18 months", depositType: DepositType.Percent, depositBasisPoints: 4000, instalmentCount: 18, instalmentAmountRule: InstalmentAmountRule.EqualSplit, frequency: PlanFrequency.Monthly },
    ],
    info: {
      prices: [
        { unitType: UnitType.House, sizeLabel: "4-bedroom terrace", priceMinor: 85_000_000 * NAIRA },
        { unitType: UnitType.House, sizeLabel: "4-bedroom terrace with BQ", priceMinor: 92_000_000 * NAIRA },
      ],
      paymentPlans: [{ planName: "18 months", summary: "40% deposit, then 18 equal monthly instalments" }],
      titleDocuments: [{ type: "right_of_occupancy", status: TitleDocumentStatus.Obtained }],
      infrastructure: [
        { item: "Roads and drainage", status: InfrastructureStatus.Done },
        { item: "Estate power supply", status: InfrastructureStatus.InProgress },
      ],
      inspection: { days: [Weekday.Saturday], times: "11am to 2pm", meetingPoint: "Site office on Airport Road", videoAvailable: true },
      approvedOffers: [],
      faqs: [{ question: "When is handover?", answer: "Completed houses are handed over within 30 days of full payment." }],
      locationDescription: "On Airport Road in Lugbe, 15 minutes to the city centre and 20 minutes to the airport.",
    },
    approve: true,
  },
  {
    estate: {
      name: "Riverside Gardens",
      location: { region: "Ogun", city: "Mowe", area: "Ofada" },
      description: "New estate. Prices and title still being confirmed.",
    },
    units: plots("R", 1, 3, 600, 6_500_000),
    plans: [],
    info: {
      prices: [{ unitType: UnitType.Plot, sizeLabel: "600 sqm", priceMinor: 6_500_000 * NAIRA, note: "Launch price, to be confirmed" }],
      paymentPlans: [],
      titleDocuments: [{ type: "excision", status: TitleDocumentStatus.InProgress }],
      infrastructure: [],
      inspection: EMPTY_INSPECTION,
      approvedOffers: [],
      faqs: [],
      locationDescription: "",
    },
    approve: false,
  },
];
