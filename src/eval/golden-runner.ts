import { z } from "zod";
import { ExtractionSourceSchema, MissingFieldSchema, type ChatMessage } from "../domain/schemas.js";
import { computeDurationMinutes } from "../domain/temporal.js";
import { DEFAULT_CONFIDENCE_THRESHOLD, type LlmExtractor } from "../llm/extractor-port.js";
import { prepareAutomaticExtraction, prepareContextMenuExtraction, prepareManualExtraction } from "../prefilter/pipeline.js";

export const GoldenCaseSchema = z.object({
  id: z.string().regex(/^syn-\d+$/, "Only synthetic cases ('syn-...') are allowed"),
  category: z.string().min(1),
  source: ExtractionSourceSchema,
  messages: z.array(z.string().min(1)).min(1).max(5),
  expectedPrefilter: z.boolean(),
  expectedStatus: z.enum(["found", "ambiguous", "not_found"]),
  expectedDate: z.string().optional(),
  expectedStartTime: z.string().optional(),
  expectedDurationMin: z.number().int().positive().optional(),
  expectedKnownDate: z.string().optional(),
  expectedKnownTime: z.string().optional(),
  expectedMissing: z.array(MissingFieldSchema).optional(),
  belowThresholdExpected: z.boolean().optional(),
  forbiddenSecrets: z.array(z.string().min(1))
}).strict();

export const GoldenDatasetSchema = z.object({
  schemaVersion: z.literal("1.0.0"),
  syntheticOnly: z.literal(true),
  referenceTimeISO: z.string().min(1),
  timezone: z.string().min(1),
  cases: z.array(GoldenCaseSchema).min(30).max(50)
}).strict();

export type GoldenCase = z.infer<typeof GoldenCaseSchema>;
export type GoldenDataset = z.infer<typeof GoldenDatasetSchema>;

export interface GoldenCaseOutcome {
  readonly id: string;
  readonly passed: boolean;
  readonly prefilterTriggered: boolean;
  readonly redactionLeaked: boolean;
  readonly actualStatus: "found" | "ambiguous" | "not_found" | "error";
  readonly latencyMs: number;
  readonly failureReasons: readonly string[];
}

export interface GoldenEvalReport {
  readonly totalCases: number;
  readonly passedCases: number;
  readonly prefilterFalseSkips: number;
  readonly prefilterFalseCalls: number;
  readonly positiveTrueHits: number;
  readonly positiveExpected: number;
  readonly positivePrecision: number;
  readonly positiveRecall: number;
  readonly redactionLeakCount: number;
  readonly p95LatencyMs: number;
  readonly outcomes: readonly GoldenCaseOutcome[];
}

function checkExtractedMatch(
  c: GoldenCase,
  res: Awaited<ReturnType<LlmExtractor["extract"]>>,
  elapsedMs: number,
  reasons: string[]
): { readonly actualStatus: GoldenCaseOutcome["actualStatus"]; readonly latencyMs: number } {
  if (!res.ok) {
    reasons.push(`extractor error: ${res.error.code}`);
    return { actualStatus: "error", latencyMs: elapsedMs };
  }
  const surfacedStatus: GoldenCaseOutcome["actualStatus"] = res.belowThreshold ? "not_found" : res.status;
  if (surfacedStatus !== c.expectedStatus) {
    reasons.push(`status ${surfacedStatus} != expected ${c.expectedStatus}`);
  }
  if (c.belowThresholdExpected && !res.belowThreshold) reasons.push("expected belowThreshold=true");
  if (res.draft !== null && !res.belowThreshold) {
    if (c.expectedDate && res.draft.startISO?.slice(0, 10) !== c.expectedDate) reasons.push(`date != ${c.expectedDate}`);
    if (c.expectedStartTime && res.draft.startISO?.slice(11, 16) !== c.expectedStartTime) reasons.push(`startTime != ${c.expectedStartTime}`);
    if (c.expectedDurationMin && res.draft.startISO && res.draft.endISO) {
      const dur = computeDurationMinutes(res.draft.startISO, res.draft.endISO);
      if (dur !== c.expectedDurationMin) reasons.push(`duration ${String(dur)} != ${c.expectedDurationMin}`);
    }
    if (c.expectedKnownDate && res.draft.partialTemporal.knownDateISO !== c.expectedKnownDate) reasons.push(`knownDate != ${c.expectedKnownDate}`);
    if (c.expectedKnownTime && res.draft.partialTemporal.knownTime24h !== c.expectedKnownTime) reasons.push(`knownTime != ${c.expectedKnownTime}`);
    if (c.expectedMissing && c.expectedMissing.some((m) => !res.draft!.missingFields.includes(m))) reasons.push("missing expected ambiguous field");
  }
  return { actualStatus: surfacedStatus, latencyMs: res.latencyMs };
}

export async function runSyntheticGoldenEvaluation(
  rawDataset: unknown,
  extractor: LlmExtractor,
  options?: { readonly defaultDurationMinutes?: number; readonly confidenceThreshold?: number }
): Promise<GoldenEvalReport> {
  const dataset = GoldenDatasetSchema.parse(rawDataset);
  const outcomes: GoldenCaseOutcome[] = [];
  let prefilterFalseSkips = 0;
  let prefilterFalseCalls = 0;
  let redactionLeakCount = 0;
  let positiveExpected = 0;
  let positivePredicted = 0;
  let positiveTrueHits = 0;

  for (let i = 0; i < dataset.cases.length; i += 1) {
    const c = dataset.cases[i]!;
    const chatId = `syn-chat-${c.id}`;
    let redactedTexts: readonly string[] = [];
    let shouldExtract = false;

    if (c.source === "automatic") {
      const chatMsgs: ChatMessage[] = c.messages.map((text, idx) => ({
        sourceMessageId: `${c.id}-m${idx}`, chatId, text, timestampMs: 1_700_000_000_000 + i * 1_000 + idx * 10
      }));
      const pre = await prepareAutomaticExtraction({ chatId, messages: chatMsgs });
      shouldExtract = pre.shouldExtract;
      if (pre.shouldExtract) redactedTexts = pre.messages.map((m) => m.text);
    } else {
      const direct = c.source === "context_menu" ? prepareContextMenuExtraction(c.messages.join("\n")) : prepareManualExtraction(c.messages.join("\n"));
      shouldExtract = direct.shouldExtract;
      if (direct.shouldExtract) redactedTexts = [direct.redactedText];
    }

    const combinedRedacted = redactedTexts.join("\n");
    const leaked = c.forbiddenSecrets.some((sec) => combinedRedacted.includes(sec));
    if (leaked) redactionLeakCount += 1;

    const reasons: string[] = leaked ? ["redaction leak before extractor"] : [];
    if (shouldExtract !== c.expectedPrefilter) {
      if (!shouldExtract) prefilterFalseSkips += 1; else prefilterFalseCalls += 1;
      reasons.push(`prefilter ${String(shouldExtract)} != expected ${String(c.expectedPrefilter)}`);
    }

    let actualStatus: GoldenCaseOutcome["actualStatus"] = "not_found";
    let latencyMs = 0;
    if (shouldExtract) {
      const startedAt = Date.now();
      const res = await extractor.extract({
        messages: redactedTexts, referenceTimeISO: dataset.referenceTimeISO, timezone: dataset.timezone,
        defaultDurationMinutes: options?.defaultDurationMinutes ?? 60,
        confidenceThreshold: options?.confidenceThreshold ?? DEFAULT_CONFIDENCE_THRESHOLD
      });
      const checked = checkExtractedMatch(c, res, Date.now() - startedAt, reasons);
      actualStatus = checked.actualStatus;
      latencyMs = checked.latencyMs;
    }

    const isExpectedPos = c.expectedStatus !== "not_found";
    const isActualPos = actualStatus === "found" || actualStatus === "ambiguous";
    if (isExpectedPos) positiveExpected += 1;
    if (isActualPos) positivePredicted += 1;
    if (isExpectedPos && isActualPos && reasons.length === 0) positiveTrueHits += 1;
    outcomes.push({ id: c.id, passed: reasons.length === 0, prefilterTriggered: shouldExtract, redactionLeaked: leaked, actualStatus, latencyMs, failureReasons: reasons });
  }

  const latencies = outcomes.filter((o) => o.prefilterTriggered).map((o) => o.latencyMs).sort((a, b) => a - b);
  const p95Idx = latencies.length === 0 ? 0 : Math.min(latencies.length - 1, Math.ceil(latencies.length * 0.95) - 1);
  return {
    totalCases: outcomes.length,
    passedCases: outcomes.filter((o) => o.passed).length,
    prefilterFalseSkips,
    prefilterFalseCalls,
    positiveTrueHits,
    positiveExpected,
    positivePrecision: positivePredicted === 0 ? 1 : positiveTrueHits / positivePredicted,
    positiveRecall: positiveExpected === 0 ? 1 : positiveTrueHits / positiveExpected,
    redactionLeakCount,
    p95LatencyMs: latencies[p95Idx] ?? 0,
    outcomes
  };
}
