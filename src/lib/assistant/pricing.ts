/**
 * Official Model Pricing and Cost Estimation
 *
 * Official OpenAI Rates (as of November 2024 / current):
 * - gpt-4o-mini:
 *   - Standard Input: $0.150 per 1M tokens ($0.000000150 per token)
 *   - Cached Input:   $0.075 per 1M tokens ($0.000000075 per token)
 *   - Standard Output:$0.600 per 1M tokens ($0.000000600 per token)
 * - gpt-4o:
 *   - Standard Input: $2.500 per 1M tokens ($0.000002500 per token)
 *   - Cached Input:   $1.250 per 1M tokens ($0.000001250 per token)
 *   - Standard Output:$10.000 per 1M tokens ($0.000010000 per token)
 *
 * Rates are fully configurable via environment variables or CMS settings.
 */

export interface ModelPricingRates {
  standardInputPerM: number; // e.g. 0.15
  cachedInputPerM: number;   // e.g. 0.075
  outputPerM: number;        // e.g. 0.60
}

export interface PricingSnapshot {
  provider: string;
  model: string;
  rates: ModelPricingRates;
  inputTokenRate: number;    // per token
  cachedTokenRate: number;   // per token
  outputTokenRate: number;   // per token
}

export interface CostCalculationResult {
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  isUsageUnknown: boolean;
  estimatedCostUsd: number | null;
  pricingSnapshot: PricingSnapshot;
}

const DEFAULT_RATES: Record<string, ModelPricingRates> = {
  "gpt-4o-mini": {
    standardInputPerM: 0.15,
    cachedInputPerM: 0.075,
    outputPerM: 0.60,
  },
  "gpt-4o": {
    standardInputPerM: 2.50,
    cachedInputPerM: 1.25,
    outputPerM: 10.00,
  },
  "gemini-1.5-flash": {
    standardInputPerM: 0.075,
    cachedInputPerM: 0.01875,
    outputPerM: 0.30,
  },
};

/**
 * Returns effective pricing rates for a given model, factoring in env overrides.
 */
export function getModelPricingRates(model: string, customRates?: Partial<ModelPricingRates>): ModelPricingRates {
  const normModel = (model || "gpt-4o-mini").toLowerCase();
  const base = DEFAULT_RATES[normModel] || DEFAULT_RATES["gpt-4o-mini"];

  // Environment variable overrides
  const envInput = process.env.AI_INPUT_TOKEN_RATE_PER_M ? Number(process.env.AI_INPUT_TOKEN_RATE_PER_M) : undefined;
  const envCached = process.env.AI_CACHED_TOKEN_RATE_PER_M ? Number(process.env.AI_CACHED_TOKEN_RATE_PER_M) : undefined;
  const envOutput = process.env.AI_OUTPUT_TOKEN_RATE_PER_M ? Number(process.env.AI_OUTPUT_TOKEN_RATE_PER_M) : undefined;

  return {
    standardInputPerM: customRates?.standardInputPerM ?? envInput ?? base.standardInputPerM,
    cachedInputPerM: customRates?.cachedInputPerM ?? envCached ?? base.cachedInputPerM,
    outputPerM: customRates?.outputPerM ?? envOutput ?? base.outputPerM,
  };
}

/**
 * Creates an immutable snapshot of the pricing configuration used for a specific API call.
 */
export function createPricingSnapshot(provider: string, model: string, customRates?: Partial<ModelPricingRates>): PricingSnapshot {
  const rates = getModelPricingRates(model, customRates);
  return {
    provider,
    model,
    rates,
    inputTokenRate: rates.standardInputPerM / 1_000_000,
    cachedTokenRate: rates.cachedInputPerM / 1_000_000,
    outputTokenRate: rates.outputPerM / 1_000_000,
  };
}

/**
 * Calculates estimated USD cost from token usage.
 * If usage is missing or incomplete, flags isUsageUnknown: true and leaves estimatedCostUsd: null.
 * Never silently defaults missing token counts to zero.
 */
export function calculateUsageCost(
  usage: {
    promptTokens?: number | null;
    cachedTokens?: number | null;
    completionTokens?: number | null;
    totalTokens?: number | null;
  } | null | undefined,
  pricing: PricingSnapshot,
): CostCalculationResult {
  if (!usage || usage.promptTokens == null || usage.completionTokens == null) {
    return {
      inputTokens: usage?.promptTokens ?? null,
      cachedInputTokens: usage?.cachedTokens ?? null,
      outputTokens: usage?.completionTokens ?? null,
      totalTokens: usage?.totalTokens ?? null,
      isUsageUnknown: true,
      estimatedCostUsd: null,
      pricingSnapshot: pricing,
    };
  }

  const promptTokens = Math.max(0, Number(usage.promptTokens) || 0);
  const cachedTokens = Math.max(0, Math.min(promptTokens, Number(usage.cachedTokens) || 0));
  const uncachedPromptTokens = promptTokens - cachedTokens;
  const completionTokens = Math.max(0, Number(usage.completionTokens) || 0);
  const totalTokens = usage.totalTokens != null ? Number(usage.totalTokens) : promptTokens + completionTokens;

  const cost =
    uncachedPromptTokens * pricing.inputTokenRate +
    cachedTokens * pricing.cachedTokenRate +
    completionTokens * pricing.outputTokenRate;

  // Round to 8 decimal places to prevent floating point inaccuracies
  const roundedCost = Math.round(cost * 100_000_000) / 100_000_000;

  return {
    inputTokens: promptTokens,
    cachedInputTokens: cachedTokens,
    outputTokens: completionTokens,
    totalTokens,
    isUsageUnknown: false,
    estimatedCostUsd: roundedCost,
    pricingSnapshot: pricing,
  };
}

/**
 * Conservative pre-call cost reservation to prevent concurrent requests from exceeding the monthly budget.
 * Assumes a full prompt (approx 1,500 tokens) + full output buffer (450 tokens).
 */
export function estimateReservationCost(model: string): number {
  const pricing = createPricingSnapshot("openai", model);
  // Default reservation: 1500 input + 450 output tokens
  return (1500 * pricing.inputTokenRate) + (450 * pricing.outputTokenRate);
}
