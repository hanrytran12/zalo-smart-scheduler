import type { ExtractionFailureMeta } from "../domain/lifecycle.js";
import type { EventDraft } from "../domain/schemas.js";
import type { ExtractionIntentAction, SemanticEventState } from "../domain/semantic-lifecycle.js";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
export const DEFAULT_CONFIDENCE_THRESHOLD = 0.65;
export const MAX_EXTRACTION_HTTP_ATTEMPTS = 2;
export const DEFAULT_ATTEMPT_TIMEOUT_MS = 10_000;
export const MAX_WALL_CLOCK_MS = 18_000;

export interface RateLimitConsumeResult {
  readonly allowed: boolean;
  readonly retryAfterMs?: number;
}

export interface ExtractionRateLimiter {
  consumeAttempt(): Promise<RateLimitConsumeResult> | RateLimitConsumeResult;
}

export interface ExtractionRequest {
  readonly messages: readonly string[];
  readonly eventMemory?: readonly string[];
  readonly referenceTimeISO: string;
  readonly timezone: string;
  readonly focusFromIndex?: number;
  readonly defaultDurationMinutes?: number;
  readonly confidenceThreshold?: number;
  readonly signal?: AbortSignal;
}

export interface TokenUsage {
  readonly promptTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
}

export interface ExtractionSuccessResult {
  readonly ok: true;
  readonly status: "found" | "ambiguous" | "not_found";
  readonly confidence: number;
  readonly belowThreshold: boolean;
  readonly draft: EventDraft | null;
  readonly groundingScore: number | null;
  readonly attemptsUsed: number;
  readonly latencyMs: number;
  readonly intentAction?: ExtractionIntentAction;
  readonly semanticState?: SemanticEventState;
  readonly tokenUsage?: TokenUsage;
}

export interface ExtractionFailureResult {
  readonly ok: false;
  readonly error: ExtractionFailureMeta;
  readonly httpStatus?: number;
  readonly tokenUsage?: TokenUsage;
  readonly message: string;
}

export type ExtractionResult = ExtractionSuccessResult | ExtractionFailureResult;

export type ConnectionTestResult =
  | {
      readonly ok: true;
      readonly model: string;
      readonly latencyMs: number;
    }
  | {
      readonly ok: false;
      readonly code: "INVALID_CONFIG" | "AUTH_FAILED" | "RATE_LIMITED" | "TIMEOUT" | "PROVIDER_ERROR";
      readonly httpStatus?: number;
      readonly message: string;
    };

export interface LlmExtractor {
  extract(request: ExtractionRequest): Promise<ExtractionResult>;
  testConnection(signal?: AbortSignal): Promise<ConnectionTestResult>;
}
