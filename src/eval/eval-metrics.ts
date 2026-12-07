import type { TokenUsage } from "../llm/extractor-port.js";
import type { CalibrationReport } from "./calibration.js";
import type { EvalSplit, ExpectedResolutionAction } from "./eval-schema.js";

export type EvalMode = "offline_mock" | "live_gemini";

export interface TokenUsageSummary {
  readonly promptTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
  readonly casesWithUsage: number;
}

export interface CategoryMetrics {
  readonly category: string;
  readonly totalCases: number;
  readonly passedCases: number;
  readonly precision: number;
  readonly recall: number;
  readonly f1Score: number;
  readonly falsePositiveRate: number;
  readonly falseNegativeRate: number;
  readonly dateTimeExactMatchRate: number;
  readonly eventResolutionAccuracy: number;
  readonly redactionLeakCount: number;
}

export interface LongConversationStats {
  readonly totalOverFiveMessages: number;
  readonly truncatedCount: number;
  readonly passedOverFiveMessages: number;
  readonly passRateOverFiveMessages: number;
}

export interface GoldenCaseOutcome {
  readonly id: string;
  readonly category: string;
  readonly split: EvalSplit;
  readonly messageCount: number;
  readonly contextTruncated: boolean;
  readonly passed: boolean;
  readonly prefilterTriggered: boolean;
  readonly redactionLeaked: boolean;
  readonly expectedPositive: boolean;
  readonly predictedPositive: boolean;
  readonly actualStatus: "found" | "ambiguous" | "not_found" | "error";
  readonly rawConfidence: number | null;
  readonly attemptsUsed: number;
  readonly latencyMs: number;
  readonly tokenUsage?: TokenUsage;
  readonly dateTimeChecked: boolean;
  readonly dateTimeMatched: boolean;
  readonly fieldChecksTotal: number;
  readonly fieldChecksPassed: number;
  readonly resolutionChecked: boolean;
  readonly resolutionMatched: boolean;
  readonly actualResolution?: ExpectedResolutionAction;
  readonly failureReasons: readonly string[];
}

export interface GoldenEvalReport {
  readonly evalMode: EvalMode;
  readonly split: "all" | EvalSplit;
  readonly totalCases: number;
  readonly passedCases: number;
  readonly prefilterFalseSkips: number;
  readonly prefilterFalseCalls: number;
  readonly positiveTrueHits: number;
  readonly positiveExpected: number;
  readonly positivePrecision: number;
  readonly positiveRecall: number;
  readonly f1Score: number;
  readonly falsePositiveRate: number;
  readonly falseNegativeRate: number;
  readonly dateTimeExactMatchRate: number;
  readonly dateTimeTotal: number;
  readonly eventFieldAccuracy: number;
  readonly eventFieldsChecked: number;
  readonly eventResolutionAccuracy: number;
  readonly eventResolutionTotal: number;
  readonly redactionLeakCount: number;
  readonly redactionLeakRate: number;
  readonly p50LatencyMs: number;
  readonly p95LatencyMs: number;
  readonly llmRequestCount: number;
  readonly tokenUsage: TokenUsageSummary;
  readonly categoryBreakdown: readonly CategoryMetrics[];
  readonly longConversationStats: LongConversationStats;
  readonly calibration?: CalibrationReport;
  readonly outcomes: readonly GoldenCaseOutcome[];
}

export function computePercentile(sortedValues: readonly number[], percentile: number): number {
  if (sortedValues.length === 0) return 0;
  const clamped = Math.min(1, Math.max(0, percentile));
  const idx = Math.min(sortedValues.length - 1, Math.max(0, Math.ceil(sortedValues.length * clamped) - 1));
  return sortedValues[idx] ?? 0;
}

function summarizeRatePair(outcomes: readonly GoldenCaseOutcome[]) {
  let tp = 0, fp = 0, tn = 0, fn = 0;
  for (const o of outcomes) {
    if (o.expectedPositive && o.predictedPositive) tp += 1;
    else if (!o.expectedPositive && o.predictedPositive) fp += 1;
    else if (!o.expectedPositive && !o.predictedPositive) tn += 1;
    else fn += 1;
  }
  const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
  const f1Score = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return { precision, recall, f1Score, falsePositiveRate: fp + tn === 0 ? 0 : fp / (fp + tn), falseNegativeRate: fn + tp === 0 ? 0 : fn / (fn + tp) };
}

function buildCategoryBreakdown(outcomes: readonly GoldenCaseOutcome[]): readonly CategoryMetrics[] {
  const byCategory = new Map<string, GoldenCaseOutcome[]>();
  for (const o of outcomes) {
    const bucket = byCategory.get(o.category);
    if (bucket === undefined) byCategory.set(o.category, [o]);
    else bucket.push(o);
  }
  return [...byCategory.entries()].map(([category, group]) => {
    const dtGroup = group.filter((o) => o.dateTimeChecked);
    const resGroup = group.filter((o) => o.resolutionChecked);
    return {
      category,
      totalCases: group.length,
      passedCases: group.filter((o) => o.passed).length,
      ...summarizeRatePair(group),
      dateTimeExactMatchRate: dtGroup.length === 0 ? 1 : dtGroup.filter((o) => o.dateTimeMatched).length / dtGroup.length,
      eventResolutionAccuracy: resGroup.length === 0 ? 1 : resGroup.filter((o) => o.resolutionMatched).length / resGroup.length,
      redactionLeakCount: group.filter((o) => o.redactionLeaked).length
    };
  });
}

export function aggregateGoldenEvalReport(params: {
  readonly evalMode: EvalMode;
  readonly split: "all" | EvalSplit;
  readonly prefilterFalseSkips: number;
  readonly prefilterFalseCalls: number;
  readonly positiveTrueHits: number;
  readonly positiveExpected: number;
  readonly positivePredicted: number;
  readonly redactionLeakCount: number;
  readonly outcomes: readonly GoldenCaseOutcome[];
  readonly calibration?: CalibrationReport;
}): GoldenEvalReport {
  const { outcomes } = params;
  const totalCases = outcomes.length;
  const overallRates = summarizeRatePair(outcomes);
  const latencies = outcomes.filter((o) => o.prefilterTriggered).map((o) => o.latencyMs).sort((a, b) => a - b);
  const dtCases = outcomes.filter((o) => o.dateTimeChecked);
  const resCases = outcomes.filter((o) => o.resolutionChecked);
  const eventFieldsChecked = outcomes.reduce((acc, o) => acc + o.fieldChecksTotal, 0);
  const eventFieldsPassed = outcomes.reduce((acc, o) => acc + o.fieldChecksPassed, 0);
  const overFive = outcomes.filter((o) => o.messageCount > 5);
  const passedOverFive = overFive.filter((o) => o.passed).length;

  let promptTokens = 0, outputTokens = 0, totalTokens = 0, casesWithUsage = 0, llmRequestCount = 0;
  for (const o of outcomes) {
    llmRequestCount += o.attemptsUsed;
    if (o.tokenUsage !== undefined) {
      casesWithUsage += 1;
      promptTokens += o.tokenUsage.promptTokens;
      outputTokens += o.tokenUsage.outputTokens;
      totalTokens += o.tokenUsage.totalTokens;
    }
  }

  return {
    evalMode: params.evalMode, split: params.split, totalCases, passedCases: outcomes.filter((o) => o.passed).length,
    prefilterFalseSkips: params.prefilterFalseSkips, prefilterFalseCalls: params.prefilterFalseCalls,
    positiveTrueHits: params.positiveTrueHits, positiveExpected: params.positiveExpected,
    positivePrecision: params.positivePredicted === 0 ? 1 : params.positiveTrueHits / params.positivePredicted,
    positiveRecall: params.positiveExpected === 0 ? 1 : params.positiveTrueHits / params.positiveExpected,
    f1Score: overallRates.f1Score, falsePositiveRate: overallRates.falsePositiveRate, falseNegativeRate: overallRates.falseNegativeRate,
    dateTimeExactMatchRate: dtCases.length === 0 ? 1 : dtCases.filter((o) => o.dateTimeMatched).length / dtCases.length, dateTimeTotal: dtCases.length,
    eventFieldAccuracy: eventFieldsChecked === 0 ? 1 : eventFieldsPassed / eventFieldsChecked, eventFieldsChecked,
    eventResolutionAccuracy: resCases.length === 0 ? 1 : resCases.filter((o) => o.resolutionMatched).length / resCases.length, eventResolutionTotal: resCases.length,
    redactionLeakCount: params.redactionLeakCount, redactionLeakRate: totalCases === 0 ? 0 : params.redactionLeakCount / totalCases,
    p50LatencyMs: computePercentile(latencies, 0.5), p95LatencyMs: computePercentile(latencies, 0.95),
    llmRequestCount, tokenUsage: { promptTokens, outputTokens, totalTokens, casesWithUsage },
    categoryBreakdown: buildCategoryBreakdown(outcomes),
    longConversationStats: {
      totalOverFiveMessages: overFive.length, truncatedCount: overFive.filter((o) => o.contextTruncated).length,
      passedOverFiveMessages: passedOverFive, passRateOverFiveMessages: overFive.length === 0 ? 1 : passedOverFive / overFive.length
    },
    ...(params.calibration !== undefined ? { calibration: params.calibration } : {}),
    outcomes
  };
}
