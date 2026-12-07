import { DEFAULT_CONFIDENCE_THRESHOLD } from "../llm/extractor-port.js";
import type { EvalSplit } from "./eval-schema.js";

const CALIBRATION_THRESHOLD_GRID = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85] as const;
const MAX_CALIBRATION_FPR = 0.1;

export interface CalibrationSample {
  readonly id: string;
  readonly split: EvalSplit;
  readonly expectedPositive: boolean;
  readonly rawConfidence: number | null;
  readonly prefilterTriggered: boolean;
  readonly status: "found" | "ambiguous" | "not_found" | "error";
}

export interface ReliabilityBin {
  readonly binIndex: number;
  readonly lowerBound: number;
  readonly upperBound: number;
  readonly count: number;
  readonly avgConfidence: number;
  readonly empiricalAccuracy: number;
}

export interface ThresholdMetrics {
  readonly threshold: number;
  readonly tp: number;
  readonly fp: number;
  readonly tn: number;
  readonly fn: number;
  readonly precision: number;
  readonly recall: number;
  readonly f1Score: number;
  readonly falsePositiveRate: number;
  readonly falseNegativeRate: number;
}

export interface CalibrationReport {
  readonly sourceMode: "offline_mock" | "live_gemini";
  readonly calibrationCount: number;
  readonly heldOutCount: number;
  readonly defaultThreshold: number;
  readonly recommendedThreshold: number;
  readonly thresholdSweep: readonly ThresholdMetrics[];
  readonly calibrationAtDefault: ThresholdMetrics;
  readonly calibrationAtRecommended: ThresholdMetrics;
  readonly heldOutAtDefault: ThresholdMetrics;
  readonly heldOutAtRecommended: ThresholdMetrics;
  readonly ece: number;
  readonly brierScore: number;
  readonly reliabilityBins: readonly ReliabilityBin[];
}

function getPositiveProbability(sample: CalibrationSample): number {
  if (!sample.prefilterTriggered || sample.status === "not_found" || sample.status === "error" || sample.rawConfidence === null) {
    return 0;
  }
  return Math.min(1, Math.max(0, sample.rawConfidence));
}

export function evaluateAtThreshold(samples: readonly CalibrationSample[], threshold: number): ThresholdMetrics {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (const s of samples) {
    const predictedPositive =
      s.prefilterTriggered && (s.status === "found" || s.status === "ambiguous") && s.rawConfidence !== null && s.rawConfidence >= threshold;
    if (s.expectedPositive && predictedPositive) tp += 1;
    else if (!s.expectedPositive && predictedPositive) fp += 1;
    else if (!s.expectedPositive && !predictedPositive) tn += 1;
    else fn += 1;
  }
  const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
  const f1Score = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  const falsePositiveRate = fp + tn === 0 ? 0 : fp / (fp + tn);
  const falseNegativeRate = fn + tp === 0 ? 0 : fn / (fn + tp);
  return { threshold, tp, fp, tn, fn, precision, recall, f1Score, falsePositiveRate, falseNegativeRate };
}

export function computeReliabilityAndError(
  samples: readonly CalibrationSample[],
  numBins = 5
): { readonly reliabilityBins: readonly ReliabilityBin[]; readonly ece: number; readonly brierScore: number } {
  const binsCount = Math.max(1, numBins);
  const binSamples: CalibrationSample[][] = Array.from({ length: binsCount }, () => []);
  let brierSum = 0;
  for (const s of samples) {
    const prob = getPositiveProbability(s);
    const target = s.expectedPositive ? 1 : 0;
    brierSum += (prob - target) ** 2;
    const rawIdx = Math.floor(prob * binsCount);
    const idx = Math.min(binsCount - 1, Math.max(0, rawIdx));
    binSamples[idx]!.push(s);
  }
  const total = samples.length;
  let ece = 0;
  const reliabilityBins: ReliabilityBin[] = binSamples.map((group, binIndex) => {
    const lowerBound = binIndex / binsCount;
    const upperBound = (binIndex + 1) / binsCount;
    if (group.length === 0) {
      return { binIndex, lowerBound, upperBound, count: 0, avgConfidence: 0, empiricalAccuracy: 0 };
    }
    const avgConfidence = group.reduce((acc, s) => acc + getPositiveProbability(s), 0) / group.length;
    const empiricalAccuracy = group.filter((s) => s.expectedPositive).length / group.length;
    if (total > 0) {
      ece += (group.length / total) * Math.abs(empiricalAccuracy - avgConfidence);
    }
    return { binIndex, lowerBound, upperBound, count: group.length, avgConfidence, empiricalAccuracy };
  });
  return { reliabilityBins, ece, brierScore: total === 0 ? 0 : brierSum / total };
}

function selectRecommendedThreshold(sweep: readonly ThresholdMetrics[], defaultThreshold: number): number {
  if (sweep.length === 0) return defaultThreshold;
  const constrained = sweep.filter((m) => m.falsePositiveRate <= MAX_CALIBRATION_FPR);
  const pool = constrained.length > 0 ? constrained : sweep;
  const sorted = [...pool].sort((a, b) => {
    const f1Diff = b.f1Score - a.f1Score;
    if (Math.abs(f1Diff) > 1e-9) return f1Diff;
    const distDiff = Math.abs(a.threshold - defaultThreshold) - Math.abs(b.threshold - defaultThreshold);
    if (Math.abs(distDiff) > 1e-9) return distDiff;
    return a.threshold - b.threshold;
  });
  return sorted[0]?.threshold ?? defaultThreshold;
}

export function buildCalibrationReport(
  samples: readonly CalibrationSample[],
  options?: { readonly sourceMode?: "offline_mock" | "live_gemini"; readonly defaultThreshold?: number }
): CalibrationReport {
  const defaultThreshold = options?.defaultThreshold ?? DEFAULT_CONFIDENCE_THRESHOLD;
  const calibrationSamples = samples.filter((s) => s.split === "calibration");
  const heldOutSamples = samples.filter((s) => s.split === "held_out");
  const calibrationPool = calibrationSamples.length > 0 ? calibrationSamples : samples;
  const thresholdSweep = CALIBRATION_THRESHOLD_GRID.map((t) => evaluateAtThreshold(calibrationPool, t));
  const recommendedThreshold = selectRecommendedThreshold(thresholdSweep, defaultThreshold);
  const heldOutError = computeReliabilityAndError(heldOutSamples.length > 0 ? heldOutSamples : calibrationPool);
  return {
    sourceMode: options?.sourceMode ?? "offline_mock",
    calibrationCount: calibrationSamples.length,
    heldOutCount: heldOutSamples.length,
    defaultThreshold,
    recommendedThreshold,
    thresholdSweep,
    calibrationAtDefault: evaluateAtThreshold(calibrationPool, defaultThreshold),
    calibrationAtRecommended: evaluateAtThreshold(calibrationPool, recommendedThreshold),
    heldOutAtDefault: evaluateAtThreshold(heldOutSamples, defaultThreshold),
    heldOutAtRecommended: evaluateAtThreshold(heldOutSamples, recommendedThreshold),
    ece: heldOutError.ece,
    brierScore: heldOutError.brierScore,
    reliabilityBins: heldOutError.reliabilityBins
  };
}
