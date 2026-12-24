import { ILlmRequest } from "../llm/interface";
import { IInspectionOutcomeOutput } from "../llm/schemas";
import { PromptSource } from "../llm/enum";
import { InterestLevel } from "./enum";

// The fake provider's inspection_outcome answer (tests, local development,
// the walkthrough): read from the rep's masked note itself, so it is
// believable and never invents a figure.
const BLOCK = new RegExp(`<untrusted_data marker="[a-f0-9]+" source="${PromptSource.InspectionNote}" ref="[^"]*">\\n([\\s\\S]*?)\\n</untrusted_data>`);
const unescape = (text: string) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const UNIT = /\b(?:plot|unit|house|block)\s+[a-z]?-?\d{1,4}[a-z]?\b/gi;
const CONCERN = /\b(?:worried about|concerned about|not sure about|complained about)\s+(?:the\s+)?([^,.;]+)/gi;

const interestOf = (note: string): InterestLevel | null => {
  if (/\bnot interested\b|\bno interest\b/i.test(note)) return InterestLevel.None;
  if (/\b(loved|very happy|ready to pay|wants to buy)\b/i.test(note)) return InterestLevel.High;
  if (/\b(happy|liked|interested)\b/i.test(note)) return InterestLevel.Medium;
  if (/\b(unsure|lukewarm|maybe)\b/i.test(note)) return InterestLevel.Low;
  return null;
};

export const fakeInspectionOutcome = (request: ILlmRequest): IInspectionOutcomeOutput => {
  const note = unescape(BLOCK.exec(request.content)?.[1] ?? "").trim();
  const concerns = [...note.matchAll(CONCERN)].map((match) => match[1].trim().slice(0, 120)).filter(Boolean).slice(0, 10);
  const units = [...new Set((note.match(UNIT) ?? []).map((unit) => unit.trim()))].slice(0, 5);
  const call = /\bcall (?:him|her|them|the buyer)?\s*(next week|tomorrow|on \w+)?/i.exec(note);
  const tidy = note ? `${note[0].toUpperCase()}${note.slice(1)}`.replace(/\s+/g, " ").slice(0, 2000) : null;
  return {
    interest: interestOf(note),
    concerns,
    tidyNotes: tidy,
    unitsText: units,
    nextAction: call ? "Call the buyer to follow up on the inspection" : null,
    nextDay: null,
  };
};
