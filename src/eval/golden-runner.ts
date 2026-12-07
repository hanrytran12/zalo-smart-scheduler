import type { ChatMessage, EventDraft } from "../domain/schemas.js";
import { DEFAULT_CONFIDENCE_THRESHOLD, type LlmExtractor, type TokenUsage } from "../llm/extractor-port.js";
import { prepareAutomaticExtraction, prepareContextMenuExtraction, prepareManualExtraction } from "../prefilter/pipeline.js";
import { buildCalibrationReport, type CalibrationSample } from "./calibration.js";
import { gradeCaseResolution, verifyDraftFields } from "./eval-grader.js";
import { aggregateGoldenEvalReport, type EvalMode, type GoldenCaseOutcome, type GoldenEvalReport } from "./eval-metrics.js";
import {
  EVAL_CATEGORIES,
  GoldenCaseSchema,
  GoldenDatasetSchema,
  type EvalSplit,
  type GoldenCase,
  type GoldenDataset
} from "./eval-schema.js";

export { EVAL_CATEGORIES, GoldenCaseSchema, GoldenDatasetSchema };
export type { EvalMode, GoldenCase, GoldenCaseOutcome, GoldenDataset, GoldenEvalReport };

export interface GoldenEvalOptions {
  readonly defaultDurationMinutes?: number;
  readonly confidenceThreshold?: number;
  readonly split?: "all" | EvalSplit;
  readonly evalMode?: EvalMode;
  readonly includeCalibration?: boolean;
}

async function runPrefilterForCase(
  c: GoldenCase,
  index: number,
  chatId: string
): Promise<{
  readonly shouldExtract: boolean;
  readonly redactedTexts: readonly string[];
  readonly contextTruncated: boolean;
  readonly droppedLead: number;
}> {
  if (c.source === "automatic") {
    const chatMsgs: ChatMessage[] = c.messages.map((text, idx) => ({
      sourceMessageId: `${c.id}-m${idx}`,
      chatId,
      text,
      timestampMs: 1_700_000_000_000 + index * 1_000 + idx * 10
    }));
    const pre = await prepareAutomaticExtraction({ chatId, messages: chatMsgs });
    if (pre.shouldExtract) {
      const redactedTexts = pre.messages.map((m) => m.text);
      return { shouldExtract: true, redactedTexts, contextTruncated: pre.truncated, droppedLead: Math.max(0, chatMsgs.length - redactedTexts.length) };
    }
    return { shouldExtract: false, redactedTexts: [], contextTruncated: chatMsgs.length > 5, droppedLead: 0 };
  }
  const direct = c.source === "context_menu" ? prepareContextMenuExtraction(c.messages.join("\n")) : prepareManualExtraction(c.messages.join("\n"));
  return direct.shouldExtract
    ? { shouldExtract: true, redactedTexts: [direct.redactedText], contextTruncated: direct.truncated, droppedLead: 0 }
    : { shouldExtract: false, redactedTexts: [], contextTruncated: false, droppedLead: 0 };
}

export async function runSyntheticGoldenEvaluation(
  rawDataset: unknown,
  extractor: LlmExtractor,
  options?: GoldenEvalOptions
): Promise<GoldenEvalReport> {
  const dataset = GoldenDatasetSchema.parse(rawDataset);
  const splitFilter = options?.split ?? "all";
  const evalMode = options?.evalMode ?? "offline_mock";
  const selectedCases = splitFilter === "all" ? dataset.cases : dataset.cases.filter((c) => c.split === splitFilter);
  const outcomes: GoldenCaseOutcome[] = [];
  const calSamples: CalibrationSample[] = [];
  let prefilterFalseSkips = 0;
  let prefilterFalseCalls = 0;
  let redactionLeakCount = 0;
  let positiveExpected = 0;
  let positivePredicted = 0;
  let positiveTrueHits = 0;

  for (let i = 0; i < selectedCases.length; i += 1) {
    const c = selectedCases[i]!;
    const chatId = `syn-chat-${c.id}`;
    const caseSplit = c.split ?? "calibration";
    const pre = await runPrefilterForCase(c, i, chatId);
    const combinedRedacted = pre.redactedTexts.join("\n");
    const leaked = c.forbiddenSecrets.some((sec) => combinedRedacted.includes(sec));
    if (leaked) redactionLeakCount += 1;

    const reasons: string[] = leaked ? ["redaction leak before extractor"] : [];
    if (pre.shouldExtract !== c.expectedPrefilter) {
      if (!pre.shouldExtract) prefilterFalseSkips += 1;
      else prefilterFalseCalls += 1;
      reasons.push(`prefilter ${String(pre.shouldExtract)} != expected ${String(c.expectedPrefilter)}`);
    }

    let actualStatus: GoldenCaseOutcome["actualStatus"] = "not_found";
    let rawConfidence: number | null = null;
    let attemptsUsed = 0;
    let latencyMs = 0;
    let tokenUsage: TokenUsage | undefined;
    let incomingDraft: EventDraft | null = null;
    let modelConfidence: number | null = null;
    let belowThreshold = false;

    const effectiveFocusIdx =
      c.source === "automatic" && c.focusFromIndex !== undefined
        ? Math.min(Math.max(0, c.focusFromIndex - pre.droppedLead), Math.max(0, pre.redactedTexts.length - 1))
        : undefined;

    if (pre.shouldExtract) {
      const startedAt = Date.now();
      const res = await extractor.extract({
        messages: pre.redactedTexts,
        referenceTimeISO: dataset.referenceTimeISO,
        timezone: dataset.timezone,
        ...(effectiveFocusIdx !== undefined && effectiveFocusIdx > 0 ? { focusFromIndex: effectiveFocusIdx } : {}),
        defaultDurationMinutes: options?.defaultDurationMinutes ?? 60,
        confidenceThreshold: options?.confidenceThreshold ?? DEFAULT_CONFIDENCE_THRESHOLD
      });
      if (!res.ok) {
        actualStatus = "error";
        attemptsUsed = res.error.attemptsUsed;
        latencyMs = Date.now() - startedAt;
        tokenUsage = res.tokenUsage;
        reasons.push(`extractor error: ${res.error.code}`);
      } else {
        rawConfidence = res.confidence;
        attemptsUsed = res.attemptsUsed;
        latencyMs = res.latencyMs;
        tokenUsage = res.tokenUsage;
        belowThreshold = res.belowThreshold;
        actualStatus = res.belowThreshold ? "not_found" : res.status;
        if (actualStatus !== c.expectedStatus) reasons.push(`status ${actualStatus} != expected ${c.expectedStatus}`);
        if (c.belowThresholdExpected && !res.belowThreshold) reasons.push("expected belowThreshold=true");
        if (!res.belowThreshold && res.status !== "not_found") {
          incomingDraft = res.draft;
          modelConfidence = res.confidence;
        }
      }
    }

    const fields = verifyDraftFields(c, incomingDraft, incomingDraft !== null && !belowThreshold, reasons);
    const resolution = gradeCaseResolution({
      c,
      chatId,
      shouldExtract: pre.shouldExtract,
      incomingDraft,
      modelConfidence,
      focusTexts: pre.redactedTexts.slice(effectiveFocusIdx ?? 0),
      reasons
    });

    const isExpectedPos = c.expectedStatus !== "not_found";
    const isActualPos = actualStatus === "found" || actualStatus === "ambiguous";
    if (isExpectedPos) positiveExpected += 1;
    if (isActualPos) positivePredicted += 1;
    if (isExpectedPos && isActualPos && reasons.length === 0) positiveTrueHits += 1;

    calSamples.push({ id: c.id, split: caseSplit, expectedPositive: isExpectedPos, rawConfidence, prefilterTriggered: pre.shouldExtract, status: actualStatus });
    outcomes.push({
      id: c.id, category: c.category, split: caseSplit, messageCount: c.messages.length, contextTruncated: pre.contextTruncated,
      passed: reasons.length === 0, prefilterTriggered: pre.shouldExtract, redactionLeaked: leaked, expectedPositive: isExpectedPos,
      predictedPositive: isActualPos, actualStatus, rawConfidence, attemptsUsed, latencyMs,
      ...(tokenUsage !== undefined ? { tokenUsage } : {}),
      dateTimeChecked: fields.dateTimeChecked, dateTimeMatched: fields.dateTimeMatched,
      fieldChecksTotal: fields.fieldChecksTotal, fieldChecksPassed: fields.fieldChecksPassed,
      resolutionChecked: resolution.checked, resolutionMatched: resolution.matched,
      ...(resolution.actualResolution !== undefined ? { actualResolution: resolution.actualResolution } : {}),
      failureReasons: reasons
    });
  }

  const shouldCalibrate = options?.includeCalibration === true || calSamples.some((s) => s.split === "held_out");
  const calibration = shouldCalibrate
    ? buildCalibrationReport(calSamples, { sourceMode: evalMode, defaultThreshold: options?.confidenceThreshold ?? DEFAULT_CONFIDENCE_THRESHOLD })
    : undefined;

  return aggregateGoldenEvalReport({
    evalMode, split: splitFilter, prefilterFalseSkips, prefilterFalseCalls, positiveTrueHits, positiveExpected, positivePredicted, redactionLeakCount, outcomes,
    ...(calibration !== undefined ? { calibration } : {})
  });
}
