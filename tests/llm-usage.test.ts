import { describe, expect, it } from "vitest";
import {
  calculateEstimatedLlmCostUsd,
  calculateEstimatedSavingsUsd,
  extractLlmUsageFromResponse,
  normalizePositiveInteger
} from "@/lib/llm-usage";

describe("llm usage normalization", () => {
  it("extracts Gemini usageMetadata", () => {
    const usage = extractLlmUsageFromResponse({
      usageMetadata: {
        promptTokenCount: 120,
        candidatesTokenCount: 45,
        totalTokenCount: 165
      },
      model: "gemini-2.0-flash"
    });

    expect(usage).toMatchObject({
      model: "gemini-2.0-flash",
      promptTokens: 120,
      completionTokens: 45,
      totalTokens: 165,
      source: "response"
    });
  });

  it("extracts OpenAI-like usage", () => {
    const usage = extractLlmUsageFromResponse({
      usage: {
        prompt_tokens: 1000,
        completion_tokens: 250,
        total_tokens: 1250
      },
      provider: "openai",
      model: "gpt-test"
    });

    expect(usage).toMatchObject({
      provider: "openai",
      model: "gpt-test",
      promptTokens: 1000,
      completionTokens: 250,
      totalTokens: 1250
    });
  });

  it("calculates total tokens when total is absent", () => {
    const usage = extractLlmUsageFromResponse({
      llm_usage: {
        prompt_tokens: 10,
        completion_tokens: 15
      }
    });

    expect(usage.totalTokens).toBe(25);
  });

  it("returns null fields when usage is absent", () => {
    const usage = extractLlmUsageFromResponse({ success: true });

    expect(usage).toEqual({
      provider: null,
      model: null,
      promptTokens: null,
      completionTokens: null,
      totalTokens: null,
      source: null
    });
  });

  it("calculates estimated cost when costs are provided", () => {
    const cost = calculateEstimatedLlmCostUsd({
      promptTokens: 1_000_000,
      completionTokens: 500_000,
      inputCostPer1M: "2",
      outputCostPer1M: "8"
    });

    expect(cost).toBe(6);
  });

  it("returns null when costs are absent", () => {
    const cost = calculateEstimatedLlmCostUsd({
      promptTokens: 1_000,
      completionTokens: 500
    });

    expect(cost).toBeNull();
  });

  it("calculates estimated savings from saved cache tokens", () => {
    const savings = calculateEstimatedSavingsUsd({
      savedPromptTokens: 2_000_000,
      savedCompletionTokens: 1_000_000,
      inputCostPer1M: "1.5",
      outputCostPer1M: "6"
    });

    expect(savings).toBe(9);
  });

  it("normalizes nonnegative safe integers and valid numeric strings", () => {
    expect(normalizePositiveInteger(0)).toBe(0);
    expect(normalizePositiveInteger(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
    expect(normalizePositiveInteger(" 0 ")).toBe(0);
    expect(normalizePositiveInteger(" 42 ")).toBe(42);
    expect(normalizePositiveInteger("1e3")).toBe(1000);
    expect(normalizePositiveInteger("0x10")).toBe(16);
    expect(normalizePositiveInteger(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("rejects invalid normalized counters instead of rounding them", () => {
    for (const value of [
      -1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity, -Infinity,
      "-1", "1.5", "9007199254740992", "NaN", "Infinity", "", "  "
    ]) {
      expect(normalizePositiveInteger(value)).toBeNull();
    }
  });

  it("skips invalid response counters and preserves zero", () => {
    const usage = extractLlmUsageFromResponse({
      llm_usage: { prompt_tokens: 1.5, completion_tokens: -1, total_tokens: Infinity },
      usage: { prompt_tokens: "0", completion_tokens: "2" }
    });

    expect(usage).toMatchObject({
      promptTokens: 0,
      completionTokens: 2,
      totalTokens: 2,
      source: "response"
    });
  });

  it("does not emit an unsafe derived total", () => {
    const usage = extractLlmUsageFromResponse({
      usage: { prompt_tokens: Number.MAX_SAFE_INTEGER, completion_tokens: 1 }
    });

    expect(usage.promptTokens).toBe(Number.MAX_SAFE_INTEGER);
    expect(usage.completionTokens).toBe(1);
    expect(usage.totalTokens).toBeNull();
    expect(usage.source).toBe("response");
  });

  it("rejects invalid counters in either cost component", () => {
    for (const value of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity, -Infinity]) {
      expect(calculateEstimatedLlmCostUsd({
        promptTokens: value, completionTokens: 0, inputCostPer1M: 1, outputCostPer1M: 1
      })).toBeNull();
      expect(calculateEstimatedLlmCostUsd({
        promptTokens: 0, completionTokens: value, inputCostPer1M: 1, outputCostPer1M: 1
      })).toBeNull();
    }
  });

  it("preserves zero costs and rejects nonfinite estimates", () => {
    expect(calculateEstimatedLlmCostUsd({
      promptTokens: 0, completionTokens: 0, inputCostPer1M: "2", outputCostPer1M: "8"
    })).toBe(0);
    expect(calculateEstimatedLlmCostUsd({
      promptTokens: 1_000_000, completionTokens: 1_000_000,
      inputCostPer1M: Number.MAX_VALUE, outputCostPer1M: Number.MAX_VALUE
    })).toBeNull();
  });

  it("validates saved counters through the same cost calculation", () => {
    expect(calculateEstimatedSavingsUsd({
      savedPromptTokens: 0, savedCompletionTokens: 0, inputCostPer1M: 1, outputCostPer1M: 1
    })).toBe(0);
    expect(calculateEstimatedSavingsUsd({
      savedPromptTokens: -1, savedCompletionTokens: 0, inputCostPer1M: 1, outputCostPer1M: 1
    })).toBeNull();
  });
});
