import { BuyerSource, BuyerStage, LostReason } from "../buyer/enum";
import { CancelBuyerStage } from "../sale/enum";
import { SeedAssignee, SeedMatch, SeedMoneyStep } from "./enum";
import { ISeedMoneyCase } from "./interface";
import { plots } from "./seedEstates";

const { Rep1, Rep2 } = SeedAssignee;
const { Record, Confirm, Reject, CorrectToConfirmed, Reverse, Refund, CancelSale } = SeedMoneyStep;

// The plots the seeded sales are on: added to Palm Grove by the Phase 4
// seed (so an existing database gets them too), leaving A-1 to A-8 and
// B-1 to B-4 for people to sell. B-6 is available again after its sale is
// cancelled.
export const SEED_MONEY_ESTATE = "Palm Grove Estate";
export const SEED_MONEY_UNITS = [...plots("A", 9, 12, 500, 15_000_000), ...plots("B", 5, 6, 648, 18_500_000)];

// Phase 4 (spec §11): sales in every state and payments in every status, in
// Demo Estates Ltd. Each case has its own buyer (new phone numbers: the
// Phase 3 buyers are untouched); every payment's reference starts "SEED-",
// so the walkthrough reset never removes it. Dates are relative to the day
// the seed runs (Africa/Lagos). Palm Grove's 12-month plan: 30% deposit due
// on the sale date, then 12 equal monthly instalments. Each case's figures
// are worked out by hand below; tests/api/seed.test.ts checks them.
export const SEED_MONEY_CASES: ISeedMoneyCase[] = [
  {
    // A-9, ₦15,000,000: deposit ₦4,500,000 (20 days ago), 12 × ₦875,000 from
    // 10 days ahead. Deposit confirmed; ₦875,000 rejected, then corrected to
    // confirmed: instalment 1 is paid early. Paid ₦5,375,000, balance
    // ₦9,625,000, nothing overdue: on track.
    title: "On time, with a rejection that was corrected",
    buyer: { name: "Bola Adebayo", phone: "0806 410 0021", source: BuyerSource.Referral, stage: BuyerStage.Negotiation, enquiredDaysAgo: 45, assignee: Rep1 },
    sale: { estateName: "Palm Grove Estate", unitLabel: "A-9", planName: "12 months", saleDate: { days: -20 }, firstDueDate: { days: 10 } },
    steps: [
      { step: Record, reference: "SEED-ONTIME-1", amountNaira: 4_500_000, paidOn: { days: -20 }, senderName: "Bola Adebayo" },
      { step: Confirm, reference: "SEED-ONTIME-1" },
      { step: Record, reference: "SEED-ONTIME-2", amountNaira: 875_000, paidOn: { days: -2 }, senderName: "Bola Adebayo" },
      { step: Reject, reference: "SEED-ONTIME-2", reason: "Not in the bank statement yet" },
      { step: CorrectToConfirmed, reference: "SEED-ONTIME-2", reason: "Found in the next day's statement" },
    ],
  },
  {
    // A-10, ₦15,000,000: deposit 30 days ago, instalment 1 (₦875,000) due in
    // 5 days. ₦5,000,000 confirmed: the deposit and ₦500,000 of instalment 1
    // (part paid, ₦375,000 still owed on it). Balance ₦10,000,000: on track.
    title: "Partly paid, not yet due",
    buyer: { name: "Emeka Nwachukwu", phone: "0806 410 0022", source: BuyerSource.Instagram, stage: BuyerStage.Negotiation, enquiredDaysAgo: 50, assignee: Rep1 },
    sale: { estateName: "Palm Grove Estate", unitLabel: "A-10", planName: "12 months", saleDate: { days: -30 }, firstDueDate: { days: 5 } },
    steps: [
      { step: Record, reference: "SEED-PART-1", amountNaira: 5_000_000, paidOn: { days: -30 }, senderName: "Emeka Nwachukwu" },
      { step: Confirm, reference: "SEED-PART-1" },
    ],
  },
  {
    // A-11, ₦15,000,000, sold 3 months ago; instalments from 2 months ago.
    // Deposit confirmed. ₦875,000 confirmed, then reversed in full (the
    // transfer bounced). ₦500,000 with a receipt waits to be verified: less
    // than what is overdue, so it doesn't cover it (Q39). Paid ₦4,500,000,
    // balance ₦10,500,000; overdue ₦1,750,000 (instalments 1 and 2; the
    // third falls due today).
    title: "Overdue, with a reversal and a payment waiting to be verified",
    buyer: { name: "Sola Martins", phone: "0806 410 0023", source: BuyerSource.TikTok, stage: BuyerStage.Negotiation, enquiredDaysAgo: 110, assignee: Rep2 },
    sale: { estateName: "Palm Grove Estate", unitLabel: "A-11", planName: "12 months", saleDate: { months: -3 }, firstDueDate: { months: -2 } },
    steps: [
      { step: Record, reference: "SEED-LATE-1", amountNaira: 4_500_000, paidOn: { months: -3 }, senderName: "Sola Martins" },
      { step: Confirm, reference: "SEED-LATE-1" },
      { step: Record, reference: "SEED-LATE-2", amountNaira: 875_000, paidOn: { months: -2 }, senderName: "Sola Martins" },
      { step: Confirm, reference: "SEED-LATE-2" },
      { step: Reverse, reference: "SEED-LATE-2", amountNaira: 875_000, reason: "The bank reversed the transfer" },
      { step: Record, reference: "SEED-LATE-3", amountNaira: 500_000, paidOn: { days: -1 }, senderName: "Sola Martins", withReceipt: true },
    ],
  },
  {
    // A-12, ₦15,000,000: ₦15,500,000 confirmed. Every instalment paid and
    // ₦500,000 credit on the sale: fully paid.
    title: "Overpaid, with credit",
    buyer: { name: "Kunle Adeyemi", phone: "0806 410 0024", source: BuyerSource.WalkIn, stage: BuyerStage.Negotiation, enquiredDaysAgo: 30 },
    sale: { estateName: "Palm Grove Estate", unitLabel: "A-12", planName: "12 months", saleDate: { days: -15 }, firstDueDate: { days: 15 } },
    steps: [
      { step: Record, reference: "SEED-CREDIT-1", amountNaira: 15_500_000, paidOn: { days: -15 }, senderName: "Kunle Adeyemi" },
      { step: Confirm, reference: "SEED-CREDIT-1" },
    ],
  },
  {
    // B-5, ₦18,500,000 outright: paid in full 40 days ago. Fully paid.
    title: "Fully paid",
    buyer: { name: "Grace Okon", phone: "0806 410 0025", source: BuyerSource.Facebook, stage: BuyerStage.Negotiation, enquiredDaysAgo: 60, assignee: Rep1 },
    sale: { estateName: "Palm Grove Estate", unitLabel: "B-5", planName: "Outright", saleDate: { days: -40 }, firstDueDate: { days: -40 } },
    steps: [
      { step: Record, reference: "SEED-FULL-1", amountNaira: 18_500_000, paidOn: { days: -40 }, senderName: "Grace Okon" },
      { step: Confirm, reference: "SEED-FULL-1" },
    ],
  },
  {
    // B-6, ₦18,500,000 on 12 months: deposit ₦5,550,000 confirmed, then the
    // sale cancelled (the buyer is Lost; B-6 is available again) and the
    // deposit refunded in full from instalments. Paid ₦5,550,000, refunded
    // ₦5,550,000.
    title: "Cancelled, deposit refunded",
    buyer: { name: "Musa Danjuma", phone: "0806 410 0026", source: BuyerSource.Realtor, stage: BuyerStage.Negotiation, enquiredDaysAgo: 40, assignee: Rep2 },
    sale: { estateName: "Palm Grove Estate", unitLabel: "B-6", planName: "12 months", saleDate: { days: -25 }, firstDueDate: { days: 5 } },
    steps: [
      { step: Record, reference: "SEED-CANCEL-1", amountNaira: 5_550_000, paidOn: { days: -25 }, senderName: "Musa Danjuma" },
      { step: Confirm, reference: "SEED-CANCEL-1" },
      { step: CancelSale, reason: "The buyer relocated and withdrew", buyerStage: CancelBuyerStage.Lost, lostReason: LostReason.Other },
      {
        step: Refund,
        reference: "SEED-CANCEL-1",
        amountNaira: 5_550_000,
        paidOn: { days: -3 },
        payoutReference: "SEED-PAYOUT-1",
        fromInstalments: true,
        reason: "Full refund after the cancellation",
      },
    ],
  },
  {
    // ₦1,000,000 reservation money on a buyer with no sale: confirmed and
    // held on the buyer (unapplied) until a sale is recorded.
    title: "Money held on a buyer with no sale",
    buyer: { name: "Rita Ugo", phone: "0806 410 0027", source: BuyerSource.WhatsApp, stage: BuyerStage.Negotiation, enquiredDaysAgo: 20, assignee: Rep1, nextAction: "Choose a plot for the reservation", nextActionInDays: 2 },
    steps: [
      { step: Record, reference: "SEED-HELD-1", amountNaira: 1_000_000, paidOn: { days: -6 }, senderName: "Rita Ugo", matchTo: SeedMatch.Buyer },
      { step: Confirm, reference: "SEED-HELD-1" },
    ],
  },
  {
    // ₦250,000 that came in with no name: unmatched, waiting.
    title: "Unmatched",
    steps: [{ step: Record, reference: "SEED-UNMATCHED-1", amountNaira: 250_000, paidOn: { days: -3 }, senderName: "J. Okoro", matchTo: SeedMatch.None }],
  },
];
