import type { ContentExtractionReply } from "../content/content-controller.js";
import { isTrustworthyConversationId } from "../domain/conversation-identity.js";
import { buildMessageFingerprint } from "../domain/event-id.js";
import { transitionSuggestionRecord, type SuggestionRecord } from "../domain/lifecycle.js";
import type { PrivacySafeLogger } from "../domain/logger.js";
import type { ExtensionResponse } from "../domain/messages.js";
import type { ChatMessage, ExtractionSource } from "../domain/schemas.js";
import { DEFAULT_CONFIDENCE_THRESHOLD, type ExtractionRateLimiter, type LlmExtractor } from "../llm/extractor-port.js";
import { buildCompactEventMemory } from "../prefilter/event-state-memory.js";
import { prepareAutomaticExtraction, prepareContextMenuExtraction, prepareManualExtraction } from "../prefilter/pipeline.js";
import { resolveExtractionConsolidation, reviseSuggestedRecord } from "./extraction-consolidator.js";
import type { ServiceWorkerRuntimeStore } from "./runtime-store.js";

export const SHARED_RATE_LIMIT_MAX_ATTEMPTS = 10;
export const SHARED_RATE_LIMIT_WINDOW_MS = 60_000;

export type LlmExtractorFactory = (config: { readonly apiKey: string; readonly model: string; readonly rateLimiter: ExtractionRateLimiter }) => LlmExtractor;

export interface ExtractionHandlerDeps {
  readonly store: ServiceWorkerRuntimeStore;
  readonly createExtractor: LlmExtractorFactory;
  readonly logger: PrivacySafeLogger;
  readonly nowMs: () => number;
  readonly createId: (prefix: string) => string;
}

export interface RunExtractionInput {
  readonly origin: ExtractionSource;
  readonly tabId: number | null;
  readonly chatId: string | null;
  readonly messages?: readonly ChatMessage[];
  readonly focusFromIndex?: number;
  readonly rawText?: string;
  readonly referenceTimeISO: string;
  readonly timezone: string;
}

interface ActiveFlight {
  readonly controller: AbortController;
  readonly origin: ExtractionSource;
  readonly chatId: string | null;
}

export class ExtractionOrchestrationHandler {
  private readonly store: ServiceWorkerRuntimeStore;
  private readonly createExtractor: LlmExtractorFactory;
  private readonly logger: PrivacySafeLogger;
  private readonly nowMs: () => number;
  private readonly createId: (prefix: string) => string;
  private readonly inFlightFingerprints = new Map<string, Promise<void>>();
  private readonly activeFlights = new Set<ActiveFlight>();

  constructor(deps: ExtractionHandlerDeps) {
    this.store = deps.store;
    this.createExtractor = deps.createExtractor;
    this.logger = deps.logger;
    this.nowMs = deps.nowMs;
    this.createId = deps.createId;
  }

  createSharedRateLimiter(): ExtractionRateLimiter {
    return {
      consumeAttempt: async () => ({
        allowed: await this.store.recordRateLimitAttempt(SHARED_RATE_LIMIT_MAX_ATTEMPTS, SHARED_RATE_LIMIT_WINDOW_MS)
      })
    };
  }

  abortAllInFlight(): void { for (const f of this.activeFlights) f.controller.abort(); this.activeFlights.clear(); }
  abortAutomaticFlights(chatId?: string): void {
    for (const f of [...this.activeFlights]) {
      if (f.origin === "automatic" && (chatId === undefined || f.chatId === chatId)) { f.controller.abort(); this.activeFlights.delete(f); }
    }
  }

  async runExtraction(input: RunExtractionInput): Promise<ExtensionResponse<ContentExtractionReply>> {
    try { await this.store.ensureBarrierReady(`extract-${input.origin}`); }
    catch { return { ok: false, error: { code: "STORAGE_ISOLATION_UNAVAILABLE", message: "Storage barrier unavailable", retryable: true } }; }
    const consent = await this.store.readConsent();
    if (!consent.granted) return { ok: false, error: { code: "CONSENT_REQUIRED", message: "Explicit data-processing consent is required", retryable: false } };
    if (input.origin === "automatic") {
      if (!isTrustworthyConversationId(input.chatId)) return { ok: false, error: { code: "UNVERIFIED_CHAT_IDENTITY", message: "Conversation identity could not be verified; automatic extraction is disabled", retryable: false } };
      if (!(await this.store.isChatOptedIn(input.chatId))) return { ok: false, error: { code: "CHAT_NOT_OPTED_IN", message: "Active chat is not opted in for automatic detection", retryable: false } };
    }

    let redactedMessages: readonly ChatMessage[];
    let fingerprint: string;
    let mappedFocusIdx: number | undefined;
    let eventMemory: readonly string[] = [];
    let existingRecords: readonly SuggestionRecord[] = [];
    if (input.origin === "automatic") {
      existingRecords = await this.store.listSuggestionsForChat(input.chatId!, input.tabId);
      const compactMemory = buildCompactEventMemory(input.chatId!, existingRecords);
      const pre = await prepareAutomaticExtraction({
        chatId: input.chatId!, messages: input.messages ?? [],
        ...(input.focusFromIndex !== undefined ? { focusFromIndex: input.focusFromIndex } : {}),
        ...(compactMemory.topics.length > 0 ? { candidateTopics: compactMemory.topics } : {})
      });
      if (!pre.shouldExtract) return { ok: true, data: { status: "skipped" } };
      redactedMessages = pre.messages;
      fingerprint = pre.latestMessageIdentity.fingerprint;
      mappedFocusIdx = pre.mappedFocusFromIndex;
      eventMemory = compactMemory.lines;
    } else {
      const direct = input.origin === "context_menu" ? prepareContextMenuExtraction(input.rawText ?? "") : prepareManualExtraction(input.rawText ?? "");
      if (!direct.shouldExtract) return { ok: true, data: { status: "skipped" } };
      const now = this.nowMs();
      const syntheticChatId = input.chatId ?? input.origin;
      redactedMessages = [{ chatId: syntheticChatId, text: direct.redactedText, timestampMs: now }];
      fingerprint = await buildMessageFingerprint({ chatId: syntheticChatId, text: direct.redactedText, timestampMs: now });
    }

    if (input.origin === "automatic") {
      if (await this.store.isMessageAlreadyHandled(fingerprint)) return { ok: true, data: { status: "skipped" } };
      if (await this.store.hasActiveSuggestionForFingerprint(fingerprint, "automatic")) return { ok: true, data: { status: "skipped" } };
      const inFlightKey = `${input.origin}:${fingerprint}`;
      const existingFlight = this.inFlightFingerprints.get(inFlightKey);
      if (existingFlight !== undefined) { await existingFlight; return { ok: true, data: { status: "skipped" } }; }
      let releaseFlight: () => void = () => {};
      const flightPromise = new Promise<void>((res) => { releaseFlight = res; });
      this.inFlightFingerprints.set(inFlightKey, flightPromise);
      try { return await this.executeGeminiFlow(input, consent.wipeGeneration, redactedMessages, fingerprint, mappedFocusIdx, eventMemory, existingRecords); }
      finally { this.inFlightFingerprints.delete(inFlightKey); releaseFlight(); }
    }
    return this.executeGeminiFlow(input, consent.wipeGeneration, redactedMessages, fingerprint, mappedFocusIdx, eventMemory, existingRecords);
  }

  private async executeGeminiFlow(
    input: RunExtractionInput, startGeneration: number, redactedMessages: readonly ChatMessage[], fingerprint: string,
    mappedFocusIdx: number | undefined, eventMemory: readonly string[], existingRecords: readonly SuggestionRecord[]
  ): Promise<ExtensionResponse<ContentExtractionReply>> {
    const settings = await this.store.readSettings();
    if (settings.geminiApiKey.trim().length === 0) return { ok: false, error: { code: "INVALID_PAYLOAD", message: "Gemini API key is not configured in Options", retryable: false } };
    const requireChatId = input.origin === "automatic" ? input.chatId : null;
    const now = this.nowMs(), suggestionId = this.createId("sug");
    const detected: SuggestionRecord = {
      suggestionId, fingerprint, origin: input.origin, tabId: input.tabId, chatId: input.chatId, draftRevision: 0, state: "Detected",
      confidence: null, draft: null, failure: null, calendarEventId: null, htmlLink: null, createdAt: now, updatedAt: now
    };
    const extracting = transitionSuggestionRecord(detected, "Extracting", {}, now);
    if (!(await this.store.commitSuggestionIfAuthorized(startGeneration, extracting, requireChatId)).committed) return { ok: true, data: { status: "skipped" } };

    const flight: ActiveFlight = { controller: new AbortController(), origin: input.origin, chatId: input.chatId };
    this.activeFlights.add(flight);
    try {
      const effectiveFocusIdx = input.origin === "automatic" ? mappedFocusIdx : undefined;
      const extractor = this.createExtractor({ apiKey: settings.geminiApiKey, model: settings.model, rateLimiter: this.createSharedRateLimiter() });
      const result = await extractor.extract({
        messages: redactedMessages.map((m) => m.text),
        ...(eventMemory.length > 0 ? { eventMemory } : {}),
        referenceTimeISO: input.referenceTimeISO, timezone: input.timezone,
        ...(effectiveFocusIdx !== undefined && effectiveFocusIdx > 0 ? { focusFromIndex: effectiveFocusIdx } : {}),
        defaultDurationMinutes: settings.defaultDurationMinutes, confidenceThreshold: DEFAULT_CONFIDENCE_THRESHOLD, signal: flight.controller.signal
      });
      if (flight.controller.signal.aborted) return { ok: true, data: { status: "skipped" } };
      if (!result.ok) {
        await this.store.commitSuggestionIfAuthorized(startGeneration, transitionSuggestionRecord(extracting, "Failed", { failure: result.error }, this.nowMs()), requireChatId);
        this.logger.record({ correlationId: suggestionId, stage: "extraction", source: input.origin, status: "error", errorCode: result.error.code });
        return { ok: false, error: { code: result.error.code === "RATE_LIMITED" ? "RATE_LIMITED" : "INTERNAL_ERROR", message: result.message, retryable: result.error.retryable } };
      }
      const focusTexts = redactedMessages.slice(effectiveFocusIdx ?? 0).map((m) => m.text);
      const isNoEvent = result.status === "not_found" || result.belowThreshold || result.draft === null;
      const modelConfidence = isNoEvent ? null : result.confidence;
      const nowRes = this.nowMs();
      const resolved = resolveExtractionConsolidation({
        origin: input.origin, chatId: input.chatId, incomingDraft: isNoEvent ? null : result.draft,
        modelConfidence, existingChatRecords: existingRecords, focusTexts,
        ...(result.intentAction !== undefined ? { modelIntentAction: result.intentAction } : {}),
        ...(result.semanticState !== undefined ? { modelSemanticState: result.semanticState } : {}),
        nowMs: nowRes
      });
      if (resolved.action === "drop_saved_repeat") {
        await this.store.commitSuggestionIfAuthorized(startGeneration, transitionSuggestionRecord(extracting, "Dismissed", { confidence: modelConfidence }, this.nowMs()), requireChatId);
        return { ok: true, data: { status: "not_found" } };
      }
      let committedRec: SuggestionRecord;
      if (resolved.action === "revise_existing") {
        committedRec = reviseSuggestedRecord(resolved.target, { draft: resolved.draft, confidence: modelConfidence, fingerprint, matchMetadata: resolved.matchMetadata, ...(resolved.semanticLifecycle !== undefined ? { semanticLifecycle: resolved.semanticLifecycle } : {}) }, this.nowMs());
        await this.store.commitSuggestionIfAuthorized(startGeneration, transitionSuggestionRecord(extracting, "Dismissed", { confidence: modelConfidence }, this.nowMs()), requireChatId);
      } else {
        const targetEvent = resolved.action === "update_saved_event" || resolved.action === "cancel_saved_event" ? resolved.targetEvent : undefined;
        const candidateTargets = resolved.action === "ambiguous_update_saved_event" || resolved.action === "ambiguous_cancel_saved_event" ? resolved.candidateTargets : undefined;
        committedRec = transitionSuggestionRecord(extracting, "Suggested", {
          draft: resolved.draft, confidence: modelConfidence, matchMetadata: resolved.matchMetadata,
          ...(resolved.semanticLifecycle !== undefined ? { semanticLifecycle: resolved.semanticLifecycle } : {}),
          ...(targetEvent !== undefined ? { targetEvent } : {}), ...(candidateTargets !== undefined ? { candidateTargets } : {})
        }, this.nowMs());
      }
      if (!(await this.store.commitSuggestionIfAuthorized(startGeneration, committedRec, requireChatId)).committed) return { ok: true, data: { status: "skipped" } };
      return { ok: true, data: { status: "suggested", suggestionId: committedRec.suggestionId, draftRevision: committedRec.draftRevision, chatId: committedRec.chatId, origin: committedRec.origin, draft: resolved.draft, confidence: modelConfidence, ...(committedRec.targetEvent !== undefined ? { targetEvent: committedRec.targetEvent } : {}), ...(committedRec.candidateTargets !== undefined ? { candidateTargets: committedRec.candidateTargets } : {}), ...(committedRec.matchMetadata !== undefined ? { matchMetadata: committedRec.matchMetadata } : {}), ...(committedRec.semanticLifecycle !== undefined ? { semanticLifecycle: committedRec.semanticLifecycle } : {}) } };
    } finally { this.activeFlights.delete(flight); }
  }
}
