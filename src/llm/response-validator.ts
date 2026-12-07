import { normalizeExtractionToDraft } from "../domain/draft-normalizer.js";
import {
  DEFAULT_DURATION_MINUTES,
  ExtractionOutputSchema,
  type EventDraft
} from "../domain/schemas.js";
import type { ExtractionIntentAction, SemanticEventState } from "../domain/semantic-lifecycle.js";
import { isValidIsoDateTimeWithOffset } from "../domain/temporal.js";
import { DEFAULT_CONFIDENCE_THRESHOLD, type ExtractionRequest } from "./extractor-port.js";
import { computeSourceGroundingScore, GROUNDING_OVERLAP_THRESHOLD } from "./grounding.js";

export { computeSourceGroundingScore, GROUNDING_OVERLAP_THRESHOLD };

const MIN_YEAR_OFFSET = -1;
const MAX_YEAR_OFFSET = 5;
const FENCED_JSON_RE = /^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i;

export type FinishReasonValidation =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: "TRUNCATED_OUTPUT" | "PROVIDER_ERROR"; readonly message: string };

export type PayloadValidationResult =
  | {
      readonly ok: true;
      readonly status: "found" | "ambiguous" | "not_found";
      readonly confidence: number;
      readonly belowThreshold: boolean;
      readonly draft: EventDraft | null;
      readonly groundingScore: number | null;
      readonly intentAction?: ExtractionIntentAction;
      readonly semanticState?: SemanticEventState;
    }
  | {
      readonly ok: false;
      readonly code: "SCHEMA_INVALID" | "UNGROUNDED_OUTPUT";
      readonly errors: readonly string[];
      readonly groundingScore?: number;
    };

export function validateFinishReason(finishReason: unknown): FinishReasonValidation {
  if (finishReason === "STOP") {
    return { ok: true };
  }
  if (finishReason === "MAX_TOKENS") {
    return { ok: false, code: "TRUNCATED_OUTPUT", message: "Gemini output truncated (MAX_TOKENS)" };
  }
  const label = typeof finishReason === "string" && finishReason.length > 0 ? finishReason : "UNKNOWN";
  return { ok: false, code: "PROVIDER_ERROR", message: `Gemini finished with non-STOP reason: ${label}` };
}

export function extractJsonValueSafely(
  rawText: string
): { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly error: string } {
  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "Empty JSON payload from Gemini" };
  }
  const fenced = FENCED_JSON_RE.exec(trimmed);
  const candidate = fenced !== null && fenced[1] !== undefined ? fenced[1].trim() : trimmed;
  try {
    return { ok: true, value: JSON.parse(candidate) };
  } catch {
    return { ok: false, error: "Malformed JSON syntax in Gemini response" };
  }
}

function collectTemporalBoundErrors(draft: EventDraft, referenceTimeISO: string): string[] {
  const refYear = Number(referenceTimeISO.slice(0, 4));
  const minYear = refYear + MIN_YEAR_OFFSET;
  const maxYear = refYear + MAX_YEAR_OFFSET;
  const errors: string[] = [];
  const checkYear = (field: string, value: string | null): void => {
    if (value === null) {
      return;
    }
    const year = Number(value.slice(0, 4));
    if (!Number.isInteger(year) || year < minYear || year > maxYear) {
      errors.push(`${field}: year ${String(year)} outside allowed range [${minYear}..${maxYear}]`);
    }
  };
  checkYear("startISO", draft.startISO);
  checkYear("endISO", draft.endISO);
  checkYear("partialTemporal.knownDateISO", draft.partialTemporal.knownDateISO);
  return errors;
}

export function validateAndNormalizeGeminiPayload(
  rawText: string,
  request: ExtractionRequest
): PayloadValidationResult {
  if (!isValidIsoDateTimeWithOffset(request.referenceTimeISO)) {
    return { ok: false, code: "SCHEMA_INVALID", errors: ["Invalid referenceTimeISO"] };
  }
  const parsedJson = extractJsonValueSafely(rawText);
  if (!parsedJson.ok) {
    return { ok: false, code: "SCHEMA_INVALID", errors: [parsedJson.error] };
  }

  const parsedSchema = ExtractionOutputSchema.safeParse(parsedJson.value);
  if (!parsedSchema.success) {
    return {
      ok: false,
      code: "SCHEMA_INVALID",
      errors: parsedSchema.error.issues.map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
    };
  }

  const raw = parsedSchema.data;
  const semFields = {
    ...(raw.intentAction !== undefined ? { intentAction: raw.intentAction } : {}),
    ...(raw.semanticState !== undefined ? { semanticState: raw.semanticState } : {})
  };
  if (raw.status === "not_found") {
    return { ok: true, status: "not_found", confidence: raw.confidence, belowThreshold: false, draft: null, groundingScore: null, ...semFields };
  }

  let draft: EventDraft | null;
  try {
    draft = normalizeExtractionToDraft(raw, request.defaultDurationMinutes ?? DEFAULT_DURATION_MINUTES);
  } catch (err) {
    return { ok: false, code: "SCHEMA_INVALID", errors: [err instanceof Error ? err.message : "Normalization failed"] };
  }
  if (draft === null) {
    return { ok: false, code: "SCHEMA_INVALID", errors: ["Expected non-null draft for found/ambiguous"] };
  }
  if (raw.semanticState === "Tentative" && draft.status === "found") {
    draft = { ...draft, status: "ambiguous", ambiguityNote: draft.ambiguityNote ?? "Đề xuất chưa chốt — kiểm tra và xác nhận trước khi lưu." };
  }

  const temporalErrors = collectTemporalBoundErrors(draft, request.referenceTimeISO);
  if (temporalErrors.length > 0) {
    return { ok: false, code: "SCHEMA_INVALID", errors: temporalErrors };
  }

  const groundingScore = computeSourceGroundingScore(draft.sourceSnippet, request.messages);
  if (groundingScore < GROUNDING_OVERLAP_THRESHOLD) {
    return {
      ok: false,
      code: "UNGROUNDED_OUTPUT",
      groundingScore,
      errors: [`sourceSnippet heuristic grounding overlap ${groundingScore.toFixed(2)} < ${GROUNDING_OVERLAP_THRESHOLD}`]
    };
  }

  const threshold = request.confidenceThreshold ?? DEFAULT_CONFIDENCE_THRESHOLD;
  return {
    ok: true,
    status: draft.status,
    confidence: raw.confidence,
    belowThreshold: raw.confidence < threshold,
    draft,
    groundingScore,
    ...semFields
  };
}
