import { APPROVED_HOST_ORIGINS, assertAllowedGeminiEndpoint } from "../domain/endpoint-allowlist.js";
import type { ExtractionFailureMeta } from "../domain/lifecycle.js";
import {
  DEFAULT_DURATION_MINUTES,
  MAX_DEFAULT_DURATION_MINUTES,
  MIN_DEFAULT_DURATION_MINUTES
} from "../domain/schemas.js";
import { isValidIsoDateTimeWithOffset } from "../domain/temporal.js";
import {
  DEFAULT_CONFIDENCE_THRESHOLD,
  type ExtractionFailureResult,
  type ExtractionRequest
} from "./extractor-port.js";

const MODEL_ID_RE = /^[a-zA-Z0-9._-]{1,64}$/;

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface GeminiHttpRequest {
  readonly apiKey: string;
  readonly model: string;
  readonly body: unknown;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}

export type GeminiHttpOutcome =
  | { readonly ok: true; readonly httpStatus: number; readonly finishReason: unknown; readonly blockReason: string | null; readonly text: string }
  | { readonly ok: false; readonly kind: "aborted" | "timeout" | "http_error" | "network_error"; readonly httpStatus?: number; readonly message: string };

export function buildGeminiGenerateContentUrl(model: string): URL {
  const cleanModel = model.trim();
  if (!MODEL_ID_RE.test(cleanModel)) {
    throw new Error("Invalid Gemini model identifier");
  }
  return assertAllowedGeminiEndpoint(
    `${APPROVED_HOST_ORIGINS.geminiApi}/v1beta/models/${cleanModel}:generateContent`
  );
}

export function buildExtractionFailure(
  code: ExtractionFailureMeta["code"],
  retryable: boolean,
  attemptsUsed: number,
  failedAt: number,
  message: string,
  httpStatus?: number
): ExtractionFailureResult {
  return {
    ok: false,
    error: { kind: "extraction", code, retryable, attemptsUsed, failedAt },
    ...(httpStatus !== undefined ? { httpStatus } : {}),
    message
  };
}

export function validateExtractionRequest(request: ExtractionRequest): string | null {
  if (request.messages.length === 0 || request.messages.every((m) => m.trim().length === 0)) {
    return "Extraction requires at least one non-empty message";
  }
  if (!isValidIsoDateTimeWithOffset(request.referenceTimeISO)) {
    return "Invalid referenceTimeISO";
  }
  if (request.timezone.trim().length === 0) {
    return "Invalid timezone";
  }
  const dur = request.defaultDurationMinutes ?? DEFAULT_DURATION_MINUTES;
  if (!Number.isInteger(dur) || dur < MIN_DEFAULT_DURATION_MINUTES || dur > MAX_DEFAULT_DURATION_MINUTES) {
    return "Invalid defaultDurationMinutes";
  }
  const threshold = request.confidenceThreshold ?? DEFAULT_CONFIDENCE_THRESHOLD;
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
    return "Invalid confidenceThreshold";
  }
  return null;
}

export function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, Math.max(0, ms));
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseGeminiEnvelope(payload: unknown): { finishReason: unknown; blockReason: string | null; text: string } {
  if (!isRecord(payload)) {
    return { finishReason: undefined, blockReason: null, text: "" };
  }
  const pf = isRecord(payload.promptFeedback) ? payload.promptFeedback : null;
  const blockReason = pf !== null && typeof pf.blockReason === "string" ? pf.blockReason : null;
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  const first = candidates.length > 0 && isRecord(candidates[0]) ? candidates[0] : null;
  if (first === null) {
    return { finishReason: undefined, blockReason, text: "" };
  }
  const content = isRecord(first.content) ? first.content : null;
  const parts = content !== null && Array.isArray(content.parts) ? content.parts : [];
  const text = parts.filter((p): p is Record<string, unknown> => isRecord(p) && typeof p.text === "string").map((p) => String(p.text)).join("");
  return { finishReason: first.finishReason, blockReason, text };
}

export async function postGeminiGenerateContent(
  fetchFn: FetchLike,
  req: GeminiHttpRequest
): Promise<GeminiHttpOutcome> {
  const endpoint = buildGeminiGenerateContentUrl(req.model);
  if (req.signal?.aborted) {
    return { ok: false, kind: "aborted", message: "Extraction cancelled by caller signal" };
  }
  const controller = new AbortController();
  let timedOut = false;
  const onCallerAbort = (): void => controller.abort();
  req.signal?.addEventListener("abort", onCallerAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(1, req.timeoutMs));

  try {
    const response = await fetchFn(endpoint.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": req.apiKey },
      body: JSON.stringify(req.body),
      signal: controller.signal
    });
    if (!response.ok) {
      return { ok: false, kind: "http_error", httpStatus: response.status, message: `Gemini API returned HTTP ${response.status}` };
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      return { ok: false, kind: "http_error", httpStatus: response.status, message: "Gemini API returned non-JSON response envelope" };
    }
    const parsed = parseGeminiEnvelope(json);
    return { ok: true, httpStatus: response.status, ...parsed };
  } catch {
    if (req.signal?.aborted) {
      return { ok: false, kind: "aborted", message: "Extraction cancelled by caller signal" };
    }
    return timedOut
      ? { ok: false, kind: "timeout", message: "Gemini API request timed out" }
      : { ok: false, kind: "network_error", message: "Network failure calling Gemini API" };
  } finally {
    clearTimeout(timer);
    req.signal?.removeEventListener("abort", onCallerAbort);
  }
}
