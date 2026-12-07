import {
  DEFAULT_ATTEMPT_TIMEOUT_MS,
  DEFAULT_GEMINI_MODEL,
  MAX_EXTRACTION_HTTP_ATTEMPTS,
  MAX_WALL_CLOCK_MS,
  type ConnectionTestResult,
  type ExtractionRateLimiter,
  type ExtractionRequest,
  type ExtractionResult,
  type LlmExtractor,
  type TokenUsage
} from "./extractor-port.js";
import {
  buildExtractionFailure,
  buildGeminiGenerateContentUrl,
  mergeTokenUsage,
  postGeminiGenerateContent,
  sleepAbortable,
  validateExtractionRequest,
  type FetchLike
} from "./gemini-http.js";
import {
  buildExtractionUserContent,
  buildGeminiGenerateBody,
  buildRepairUserContent
} from "./prompt-builder.js";
import { validateAndNormalizeGeminiPayload, validateFinishReason } from "./response-validator.js";

const DEFAULT_RETRY_BASE_MS = 250;
const DEFAULT_RETRY_JITTER_MS = 250;
const MIN_RETRY_WINDOW_MS = 50;

export interface GeminiExtractorConfig {
  readonly apiKey: string;
  readonly model?: string;
  readonly rateLimiter?: ExtractionRateLimiter;
  readonly fetchFn?: FetchLike;
  readonly now?: () => number;
  readonly random?: () => number;
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly attemptTimeoutMs?: number;
  readonly wallClockBudgetMs?: number;
  readonly retryBaseMs?: number;
  readonly retryJitterMs?: number;
}

export class GeminiExtractor implements LlmExtractor {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly rateLimiter: ExtractionRateLimiter | undefined;
  private readonly fetchFn: FetchLike;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly attemptTimeoutMs: number;
  private readonly wallClockBudgetMs: number;
  private readonly retryBaseMs: number;
  private readonly retryJitterMs: number;

  constructor(config: GeminiExtractorConfig) {
    this.apiKey = config.apiKey.trim();
    this.model = (config.model ?? DEFAULT_GEMINI_MODEL).trim();
    this.rateLimiter = config.rateLimiter;
    this.fetchFn = config.fetchFn ?? ((input, init) => globalThis.fetch(input, init));
    this.now = config.now ?? Date.now;
    this.random = config.random ?? Math.random;
    this.sleep = config.sleep ?? sleepAbortable;
    this.attemptTimeoutMs = Math.min(DEFAULT_ATTEMPT_TIMEOUT_MS, Math.max(50, config.attemptTimeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS));
    this.wallClockBudgetMs = Math.min(MAX_WALL_CLOCK_MS, Math.max(100, config.wallClockBudgetMs ?? MAX_WALL_CLOCK_MS));
    this.retryBaseMs = Math.max(0, config.retryBaseMs ?? DEFAULT_RETRY_BASE_MS);
    this.retryJitterMs = Math.max(0, config.retryJitterMs ?? DEFAULT_RETRY_JITTER_MS);
  }

  private isValidConfig(): string | null {
    if (this.apiKey.length === 0) {
      return "Gemini API key is not configured";
    }
    try {
      buildGeminiGenerateContentUrl(this.model);
      return null;
    } catch {
      return "Disallowed or invalid Gemini model";
    }
  }

  async extract(request: ExtractionRequest): Promise<ExtractionResult> {
    const startMs = this.now();
    const cfgErr = this.isValidConfig();
    if (cfgErr !== null) {
      return buildExtractionFailure("PROVIDER_ERROR", false, 0, startMs, cfgErr);
    }
    const inputErr = validateExtractionRequest(request);
    if (inputErr !== null) {
      return buildExtractionFailure("SCHEMA_INVALID", false, 0, startMs, inputErr);
    }

    const deadlineMs = startMs + this.wallClockBudgetMs;
    let attemptsUsed = 0;
    let userPrompt = buildExtractionUserContent(request);
    let tokenUsage: TokenUsage | undefined;

    while (attemptsUsed < MAX_EXTRACTION_HTTP_ATTEMPTS) {
      if (request.signal?.aborted) {
        return buildExtractionFailure("CANCELLED_BY_WIPE", false, attemptsUsed, this.now(), "Extraction cancelled", undefined, tokenUsage);
      }
      const remainingMs = deadlineMs - this.now();
      if (remainingMs <= 0) {
        return buildExtractionFailure("TIMEOUT", true, attemptsUsed, this.now(), "Wall-clock budget exceeded", undefined, tokenUsage);
      }
      if (this.rateLimiter !== undefined && !(await this.rateLimiter.consumeAttempt()).allowed) {
        return buildExtractionFailure("RATE_LIMITED", false, attemptsUsed, this.now(), "Shared rate limit reached", undefined, tokenUsage);
      }

      attemptsUsed += 1;
      const outcome = await postGeminiGenerateContent(this.fetchFn, {
        apiKey: this.apiKey,
        model: this.model,
        body: buildGeminiGenerateBody(userPrompt),
        timeoutMs: Math.min(this.attemptTimeoutMs, remainingMs),
        signal: request.signal
      });

      if (!outcome.ok) {
        if (outcome.kind === "aborted") {
          return buildExtractionFailure("CANCELLED_BY_WIPE", false, attemptsUsed, this.now(), outcome.message, undefined, tokenUsage);
        }
        const status = outcome.httpStatus;
        if (status === 429) {
          return buildExtractionFailure("RATE_LIMITED", false, attemptsUsed, this.now(), outcome.message, status, tokenUsage);
        }
        if (status !== undefined && status >= 400 && status < 500) {
          return buildExtractionFailure("PROVIDER_ERROR", false, attemptsUsed, this.now(), outcome.message, status, tokenUsage);
        }
        const jitterUnit = Math.min(1, Math.max(0, this.random()));
        const delay = Math.round(this.retryBaseMs + jitterUnit * this.retryJitterMs);
        if (attemptsUsed < MAX_EXTRACTION_HTTP_ATTEMPTS && deadlineMs - this.now() > delay + MIN_RETRY_WINDOW_MS) {
          await this.sleep(delay, request.signal);
          continue;
        }
        return buildExtractionFailure(outcome.kind === "timeout" ? "TIMEOUT" : "PROVIDER_ERROR", true, attemptsUsed, this.now(), outcome.message, status, tokenUsage);
      }

      tokenUsage = mergeTokenUsage(tokenUsage, outcome.tokenUsage);
      if (outcome.blockReason !== null) {
        return buildExtractionFailure("PROVIDER_ERROR", false, attemptsUsed, this.now(), `Gemini blocked prompt: ${outcome.blockReason}`, outcome.httpStatus, tokenUsage);
      }
      const finish = validateFinishReason(outcome.finishReason);
      if (!finish.ok) {
        return buildExtractionFailure(finish.code, false, attemptsUsed, this.now(), finish.message, outcome.httpStatus, tokenUsage);
      }

      const validated = validateAndNormalizeGeminiPayload(outcome.text, request);
      if (validated.ok) {
        return { ...validated, attemptsUsed, latencyMs: Math.max(0, this.now() - startMs), ...(tokenUsage !== undefined ? { tokenUsage } : {}) };
      }
      if (attemptsUsed < MAX_EXTRACTION_HTTP_ATTEMPTS && deadlineMs - this.now() > MIN_RETRY_WINDOW_MS) {
        userPrompt = buildRepairUserContent(request, outcome.text, validated.errors);
        continue;
      }
      return buildExtractionFailure(validated.code, false, attemptsUsed, this.now(), validated.errors[0] ?? "Validation failed", outcome.httpStatus, tokenUsage);
    }
    return buildExtractionFailure("PROVIDER_ERROR", false, attemptsUsed, this.now(), "Retry budget exhausted", undefined, tokenUsage);
  }

  async testConnection(signal?: AbortSignal): Promise<ConnectionTestResult> {
    const startMs = this.now();
    const cfgErr = this.isValidConfig();
    if (cfgErr !== null) {
      return { ok: false, code: "INVALID_CONFIG", message: cfgErr };
    }
    if (signal?.aborted) {
      return { ok: false, code: "PROVIDER_ERROR", message: "Connection test cancelled" };
    }
    if (this.rateLimiter !== undefined && !(await this.rateLimiter.consumeAttempt()).allowed) {
      return { ok: false, code: "RATE_LIMITED", message: "Shared extraction rate limit reached" };
    }
    const outcome = await postGeminiGenerateContent(this.fetchFn, {
      apiKey: this.apiKey,
      model: this.model,
      body: { contents: [{ role: "user", parts: [{ text: "ping" }] }], generationConfig: { maxOutputTokens: 16, temperature: 0 } },
      timeoutMs: this.attemptTimeoutMs,
      signal
    });
    if (!outcome.ok) {
      const code = outcome.httpStatus === 401 || outcome.httpStatus === 403 ? "AUTH_FAILED"
        : outcome.httpStatus === 429 ? "RATE_LIMITED"
        : outcome.kind === "timeout" ? "TIMEOUT" : "PROVIDER_ERROR";
      return { ok: false, code, httpStatus: outcome.httpStatus, message: outcome.message };
    }
    return { ok: true, model: this.model, latencyMs: Math.max(0, this.now() - startMs) };
  }
}
