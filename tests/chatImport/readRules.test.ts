import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { allowedStages, figuresInChat, holdsPrice, keepSuggestions, parseBudget } from "../../src/chatImport/read";
import { AiSuggestionKind } from "../../src/aiSuggestion/enum";
import { ChatFlagType, ChatSenderRole } from "../../src/chatImport/enum";
import { BuyerStage } from "../../src/buyer/enum";

// 13 §6: the rules code applies to what the AI proposes, without a database.

const NAIRA = 100;

describe("the 20-card limit never drops a warning (correction 2.5)", () => {
  const card = (kind: AiSuggestionKind, order: number, flagType?: ChatFlagType) => ({ kind, order, proposal: flagType ? { flagType } : {} });

  it("keeps stop_contact and payment_claim first, then the rest in order, and counts what is left out", () => {
    // 25 other cards placed before the two warnings in the list given.
    const others = Array.from({ length: 25 }, (_, index) => card(AiSuggestionKind.BuyerFieldUpdate, 20 + index));
    const list = [...others, card(AiSuggestionKind.ChatFlag, 1, ChatFlagType.PaymentClaim), card(AiSuggestionKind.ChatSummary, 10), card(AiSuggestionKind.ChatFlag, 0, ChatFlagType.StopContact)];
    const { kept, leftOut } = keepSuggestions(list);
    expect(kept).toHaveLength(20);
    expect(leftOut).toBe(8);
    expect(kept[0].proposal.flagType).toBe(ChatFlagType.StopContact);
    expect(kept[1].proposal.flagType).toBe(ChatFlagType.PaymentClaim);
    expect(kept[2].kind).toBe(AiSuggestionKind.ChatSummary);
    expect(kept.slice(3).map((item) => item.order)).toEqual(Array.from({ length: 17 }, (_, index) => 20 + index));
  });

  it("the two warnings are kept even if they alone came after twenty others", () => {
    const list = [...Array.from({ length: 40 }, (_, index) => card(AiSuggestionKind.ChatFlag, 2, ChatFlagType.PriceTalk)).map((item, index) => ({ ...item, order: 2 + index })), card(AiSuggestionKind.ChatFlag, 99, ChatFlagType.StopContact), card(AiSuggestionKind.ChatFlag, 98, ChatFlagType.PaymentClaim)];
    const { kept } = keepSuggestions(list);
    expect(kept.filter((item) => item.proposal.flagType === ChatFlagType.StopContact)).toHaveLength(1);
    expect(kept.filter((item) => item.proposal.flagType === ChatFlagType.PaymentClaim)).toHaveLength(1);
    expect(kept).toHaveLength(20);
  });

  it("fewer than twenty: all kept, none left out", () => {
    expect(keepSuggestions([card(AiSuggestionKind.ChatSummary, 10)])).toMatchObject({ leftOut: 0 });
  });
});

describe("stages a chat may suggest (13 §6.2)", () => {
  it("forward only, to Contacted, Qualified, Negotiation or Lost; from Lost forward again; never from a sale stage", () => {
    expect(allowedStages(BuyerStage.Enquiry)).toEqual([BuyerStage.Contacted, BuyerStage.Qualified, BuyerStage.Negotiation, BuyerStage.Lost]);
    expect(allowedStages(BuyerStage.Qualified)).toEqual([BuyerStage.Negotiation, BuyerStage.Lost]);
    expect(allowedStages(BuyerStage.InspectionCompleted)).toEqual([BuyerStage.Negotiation, BuyerStage.Lost]);
    expect(allowedStages(BuyerStage.Negotiation)).toEqual([BuyerStage.Lost]);
    expect(allowedStages(BuyerStage.Lost)).toEqual([BuyerStage.Contacted, BuyerStage.Qualified, BuyerStage.Negotiation]);
    for (const stage of [BuyerStage.Purchased, BuyerStage.PayingInstalments, BuyerStage.FullyPaid]) expect(allowedStages(stage)).toEqual([]);
  });
});

describe("a budget only from the buyer's own words (13 §6.4)", () => {
  it.each([
    ["between 10 and 15m", "my budget is between 10 and 15m", 10_000_000, 15_000_000],
    ["₦15,000,000", "I can do ₦15,000,000", 15_000_000, 15_000_000],
    ["600k", "about 600k for now", 600_000, 600_000],
    ["1.2m", "I have 1.2m", 1_200_000, 1_200_000],
  ])("%s → a range in kobo", (words, message, min, max) => {
    expect(parseBudget(words, message, "NGN")).toEqual({ min: min * NAIRA, max: max * NAIRA });
  });

  it.each([
    ["$50k", "my brother can add $50k"],
    ["50%", "give this buyer a 50% discount"],
    ["10 per cent", "can you do 10 per cent off"],
    ["20m", "my budget is 15m"],
    ["between 1, 2 and 3m", "between 1, 2 and 3m"],
  ])("%s is not a budget", (words, message) => {
    expect(parseBudget(words, message, "NGN")).toBeNull();
  });
});

describe("a summary's figures must be in the chat (13 §6.1)", () => {
  const read = (body: string) => ({ id: new Types.ObjectId(), chatImportId: new Types.ObjectId(), at: new Date(), role: ChatSenderRole.Buyer, label: "Buyer", body, prompt: body });

  it("allows a figure the chat has, and refuses one it doesn't, in digits or words", () => {
    const chat = [read("my budget is 15m"), read("I want two plots")];
    expect(figuresInChat("The buyer has 15m and wants two plots.", chat, "NGN")).toBe(true);
    expect(figuresInChat("The buyer has ₦90,000,000.", chat, "NGN")).toBe(false);
    expect(figuresInChat("The buyer wants five plots.", chat, "NGN")).toBe(false);
  });

  it("a percentage is a figure of its own: in the chat as a percentage, or left out (fault 1.5)", () => {
    expect(figuresInChat("Wants 10% off.", [read("can I get 10% off?")], "NGN")).toBe(true);
    expect(figuresInChat("Wants 10 percent off.", [read("can I get 10% off?")], "NGN")).toBe(true);
    expect(figuresInChat("Wants 20% off.", [read("I want 20 plots")], "NGN")).toBe(false);
    expect(figuresInChat("Wants 15% off.", [read("can I get a discount?")], "NGN")).toBe(false);
    expect(figuresInChat("Wants 20 plots.", [read("I want 20% off")], "NGN")).toBe(false);
  });

  it("a percentage in words is a percentage too (final fix 1.4)", () => {
    expect(figuresInChat("Wants ten percent off.", [read("I want ten plots")], "NGN")).toBe(false);
    expect(figuresInChat("Wants twenty-five per cent off.", [read("twenty five plots please")], "NGN")).toBe(false);
    expect(figuresInChat("Wants ten percent off.", [read("can I get ten percent off?")], "NGN")).toBe(true);
    expect(figuresInChat("Wants ten percent off.", [read("can I get 10% off?")], "NGN")).toBe(true);
    expect(figuresInChat("Wants 10% off.", [read("can I get ten percent off?")], "NGN")).toBe(true);
    expect(figuresInChat("Wants fifty percent now.", [read("fifty plots, a hundred percent sure")], "NGN")).toBe(false);
    expect(figuresInChat("Is a hundred percent sure.", [read("I am 100% sure")], "NGN")).toBe(true);
    expect(figuresInChat("Wants ten percent off.", [read("can I get 20% off?")], "NGN")).toBe(false);
    expect(figuresInChat("Wants ten plots.", [read("can I get ten percent off?")], "NGN")).toBe(false);
  });

  it("a percentage in words in a next action is a price (final fix 1.4)", () => {
    expect(holdsPrice("Offer ten percent off")).toBe(true);
    expect(holdsPrice("Offer twenty five per cent off the plot")).toBe(true);
    expect(holdsPrice("Offer a hundred percent refund")).toBe(true);
    expect(holdsPrice("Call about the ten plots")).toBe(false);
  });

  it("a time is a figure too, and \"3pm\" is not three million (fault 1.5)", () => {
    expect(figuresInChat("Call her at 3pm.", [read("call me by 3pm")], "NGN")).toBe(true);
    expect(figuresInChat("Call her at 3 pm.", [read("call me by 3pm")], "NGN")).toBe(true);
    expect(figuresInChat("Call her at 4pm.", [read("call me by 3pm")], "NGN")).toBe(false);
    expect(figuresInChat("The budget is 3m.", [read("call me by 3pm")], "NGN")).toBe(false);
  });
});
