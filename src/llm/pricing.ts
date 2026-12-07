import { AiModel } from "./enum";
import { ILlmUsage } from "./interface";

interface IModelPrice {
  // US dollars per million tokens, from the Anthropic pricing page
  // (checked 7 December 2026).
  inputPerMTok: number;
  outputPerMTok: number;
  // Haiku 5.5 charges more for prompts over 100K tokens.
  longPrompt?: { aboveTokens: number; inputPerMTok: number; outputPerMTok: number };
  // Cache reads, as a fraction of the input price.
  cacheReadMultiplier: number;
}

// Cache writes (5-minute) cost 1.25× the input price on every model.
const CACHE_WRITE_MULTIPLIER = 1.25;

export const MODEL_PRICES: Record<AiModel, IModelPrice> = {
  [AiModel.Haiku55]: {
    inputPerMTok: 0.1,
    outputPerMTok: 0.5,
    longPrompt: { aboveTokens: 100_000, inputPerMTok: 0.5, outputPerMTok: 2.5 },
    cacheReadMultiplier: 0.1,
  },
  [AiModel.Sonnet55]: { inputPerMTok: 2, outputPerMTok: 10, cacheReadMultiplier: 0.05 },
  [AiModel.Opus55]: { inputPerMTok: 4, outputPerMTok: 20, cacheReadMultiplier: 0.05 },
};

const MICRO = 1_000_000;

// The cost of one call in micro-dollars (millionths of a US dollar), a whole
// number rounded up so metering never undercounts.
export const costMicroUsd = (model: AiModel, usage: ILlmUsage): number => {
  const price = MODEL_PRICES[model];
  const promptTokens = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  const rates = price.longPrompt && promptTokens > price.longPrompt.aboveTokens ? price.longPrompt : price;
  // dollars per token × MICRO = micro-dollars per token; per MTok cancels MICRO.
  const micro =
    usage.inputTokens * rates.inputPerMTok +
    usage.outputTokens * rates.outputPerMTok +
    usage.cacheReadTokens * rates.inputPerMTok * price.cacheReadMultiplier +
    usage.cacheWriteTokens * rates.inputPerMTok * CACHE_WRITE_MULTIPLIER;
  return Math.ceil(Number(micro.toFixed(6)));
};

export const usdToMicro = (usd: number) => Math.round(usd * MICRO);
