import type { GoogleCalendarClient } from "../calendar/calendar-client.js";
import type { ContentCalendarSaveReply, ContentPushMessage } from "../content/content-controller.js";
import { createPrivacySafeLogger, type PrivacySafeLogger } from "../domain/logger.js";
import { parseExtensionRequest, type ExtensionRequest, type ExtensionResponse } from "../domain/messages.js";
import { StorageIsolationError } from "../domain/storage-barrier.js";
import { EMPTY_SELECTION_NOTICE, formatContextMenuNotice } from "./context-menu.js";
import { ExtractionOrchestrationHandler, type LlmExtractorFactory } from "./extraction-handler.js";
import { executeOrchestratedDelete, executeOrchestratedSaveOrUpdate } from "./orchestrator-calendar-ops.js";
import type { ServiceWorkerRuntimeStore } from "./runtime-store.js";
import { classifyExtensionSender, isRequestAllowedForSender, type ClassifiedSender, type RuntimeSenderLike } from "./sender-guard.js";

export interface TabPushMessenger {
  sendToTab(tabId: number, message: ContentPushMessage): Promise<void>;
  broadcastToZaloTabs(message: ContentPushMessage): Promise<void>;
}

export interface OrchestratorDeps {
  readonly runtimeId: string;
  readonly store: ServiceWorkerRuntimeStore;
  readonly createExtractor: LlmExtractorFactory;
  readonly calendarClient: GoogleCalendarClient;
  readonly tabMessenger?: TabPushMessenger;
  readonly logger?: PrivacySafeLogger;
  readonly nowMs?: () => number;
}

export class ServiceWorkerOrchestrator {
  private readonly runtimeId: string;
  private readonly store: ServiceWorkerRuntimeStore;
  private readonly createExtractor: LlmExtractorFactory;
  private readonly calendarClient: GoogleCalendarClient;
  private readonly tabMessenger: TabPushMessenger | undefined;
  private readonly logger: PrivacySafeLogger;
  private readonly nowMs: () => number;
  private readonly extraction: ExtractionOrchestrationHandler;
  private bootReconcilePromise: Promise<unknown> | null = null;
  private idCounter = 0;

  constructor(deps: OrchestratorDeps) {
    this.runtimeId = deps.runtimeId;
    this.store = deps.store;
    this.createExtractor = deps.createExtractor;
    this.calendarClient = deps.calendarClient;
    this.tabMessenger = deps.tabMessenger;
    this.nowMs = deps.nowMs ?? (() => Date.now());
    this.logger = deps.logger ?? createPrivacySafeLogger(this.nowMs);
    this.extraction = new ExtractionOrchestrationHandler({ store: this.store, createExtractor: this.createExtractor, logger: this.logger, nowMs: this.nowMs, createId: (p) => this.nextId(p) });
  }

  private nextId(prefix: string): string { this.idCounter += 1; return `${prefix}_${this.nowMs()}_${this.idCounter}`; }

  triggerBootReconciliation(): Promise<unknown> {
    if (this.bootReconcilePromise === null) {
      this.bootReconcilePromise = Promise.all([
        this.store.reapStaleExtractingSuggestions().catch(() => 0),
        this.store.invalidateLegacyWatchedChats().catch(() => []),
        this.calendarClient.reconcilePendingWrites().catch(() => null)
      ]);
    }
    return this.bootReconcilePromise;
  }

  async handleMessage(rawRequest: unknown, sender: RuntimeSenderLike | undefined): Promise<ExtensionResponse<unknown>> {
    const classified = classifyExtensionSender(sender, this.runtimeId);
    if (!classified.ok) return { ok: false, error: { code: "UNAUTHORIZED_SENDER", message: `Unauthorized sender (${classified.reason})`, retryable: false } };
    const parsed = parseExtensionRequest(rawRequest);
    if (!parsed.ok) return parsed;
    if (!isRequestAllowedForSender(classified.sender, parsed.request.type)) {
      return { ok: false, error: { code: "UNAUTHORIZED_SENDER", message: `Request ${parsed.request.type} is forbidden for sender`, retryable: false } };
    }
    return this.dispatchRequest(parsed.request, classified.sender);
  }

  async handleContextMenuSelection(selectedText: string, tabId: number, referenceTimeISO: string, timezone: string): Promise<ExtensionResponse<unknown>> {
    if (!Number.isInteger(tabId) || tabId < 0) return { ok: false, error: { code: "UNAUTHORIZED_SENDER", message: "Invalid tabId for context menu selection", retryable: false } };
    if (selectedText.trim().length === 0) {
      await this.tabMessenger?.sendToTab(tabId, { type: "PUSH_NOTICE", notice: { message: EMPTY_SELECTION_NOTICE, tone: "error" } });
      return { ok: false, error: { code: "INVALID_PAYLOAD", message: "No selected text found", retryable: false } };
    }
    const result = await this.extraction.runExtraction({ origin: "context_menu", tabId, chatId: null, rawText: selectedText, referenceTimeISO, timezone });
    if (result.ok && result.data.status === "suggested" && result.data.draft !== undefined && result.data.suggestionId !== undefined) {
      await this.tabMessenger?.sendToTab(tabId, {
        type: "PUSH_SUGGESTION",
        item: {
          suggestionId: result.data.suggestionId, draftRevision: result.data.draftRevision ?? 0, chatId: null, origin: "context_menu",
          draft: result.data.draft, confidence: result.data.confidence ?? null, status: "suggested", errorMessage: null, fallbackTemplateUrl: null, htmlLink: null,
          ...(result.data.matchMetadata !== undefined ? { matchMetadata: result.data.matchMetadata } : {}),
          ...(result.data.semanticLifecycle !== undefined ? { semanticLifecycle: result.data.semanticLifecycle } : {})
        }
      });
    } else {
      await this.tabMessenger?.sendToTab(tabId, { type: "PUSH_NOTICE", notice: formatContextMenuNotice(result) });
    }
    return result;
  }

  private toStorageError(err: unknown): ExtensionResponse<never> {
    if (err instanceof StorageIsolationError) return { ok: false, error: { code: "STORAGE_ISOLATION_UNAVAILABLE", message: "Storage barrier unavailable", retryable: true } };
    return { ok: false, error: { code: "INTERNAL_ERROR", message: "Unexpected runtime storage error", retryable: false } };
  }

  private async dispatchRequest(req: ExtensionRequest, sender: ClassifiedSender): Promise<ExtensionResponse<unknown>> {
    if (req.type === "EXTRACT_AUTOMATIC") {
      if (this.bootReconcilePromise !== null) await this.bootReconcilePromise;
      return this.extraction.runExtraction({
        origin: "automatic", tabId: sender.tabId, chatId: req.chatId, messages: req.messages,
        ...(req.focusFromIndex !== undefined ? { focusFromIndex: req.focusFromIndex } : {}),
        referenceTimeISO: req.referenceTimeISO, timezone: req.timezone
      });
    }
    if (req.type === "EXTRACT_MANUAL") {
      return this.extraction.runExtraction({ origin: "manual_input", tabId: null, chatId: null, rawText: req.text, referenceTimeISO: req.referenceTimeISO, timezone: req.timezone });
    }
    if (req.type === "CREATE_CALENDAR_EVENT") return this.handleCreateCalendarEvent(req, sender);
    if (req.type === "DELETE_CALENDAR_EVENT") return this.handleDeleteCalendarEvent(req, sender);
    if (req.type === "DISMISS_SUGGESTION") return this.handleDismissSuggestion(req, sender);
    if (req.type === "TOGGLE_CHAT_OPT_IN") return this.handleToggleChatOptIn(req);
    if (req.type === "SET_CONSENT") return this.handleSetConsent(req);
    if (req.type === "CLEAR_LOCAL_DATA") return this.handleClearLocalData(req);
    if (req.type === "GET_EXTENSION_STATUS") {
      try { return { ok: true, data: await this.store.readPublicExtensionStatus(req.activeChatId) }; } catch (err) { return this.toStorageError(err); }
    }
    if (req.type === "AUTH_CONNECT") {
      try {
        const res = await this.calendarClient.connect(this.nextId("epoch"), true);
        if (res.stale) return { ok: false, error: { code: "CONFLICT_OR_STALE", message: "Calendar connection superseded by reset, wipe, or disconnect", retryable: true } };
        return { ok: true, data: res };
      } catch (err) { return this.toStorageError(err); }
    }
    if (req.type === "AUTH_DISCONNECT") {
      try { return { ok: true, data: await this.calendarClient.disconnect(this.nextId("epoch")) }; } catch (err) { return this.toStorageError(err); }
    }
    try {
      const settings = await this.store.readSettings();
      if (settings.geminiApiKey.trim().length === 0) return { ok: false, error: { code: "INVALID_PAYLOAD", message: "Gemini API key is empty", retryable: false } };
      return { ok: true, data: await this.createExtractor({ apiKey: settings.geminiApiKey, model: settings.model, rateLimiter: this.extraction.createSharedRateLimiter() }).testConnection() };
    } catch (err) { return this.toStorageError(err); }
  }

  private async handleToggleChatOptIn(req: Extract<ExtensionRequest, { readonly type: "TOGGLE_CHAT_OPT_IN" }>): Promise<ExtensionResponse<unknown>> {
    try {
      if (!req.enabled) this.extraction.abortAutomaticFlights(req.chatId);
      const res = await this.store.toggleWatchedChatAtomic(req.chatId, req.label, req.enabled);
      if (!res.ok) {
        return res.reason === "UNVERIFIED_CHAT_IDENTITY"
          ? { ok: false, error: { code: "UNVERIFIED_CHAT_IDENTITY", message: "Cannot opt in a conversation without a verified stable ID", retryable: false } }
          : { ok: false, error: { code: "CONSENT_REQUIRED", message: "Consent required before opting in a chat", retryable: false } };
      }
      if (!req.enabled) await this.tabMessenger?.broadcastToZaloTabs({ type: "CLEAR_SUGGESTIONS", chatId: req.chatId });
      return { ok: true, data: { chatId: req.chatId, enabled: req.enabled } };
    } catch (err) { return this.toStorageError(err); }
  }

  private async handleSetConsent(req: Extract<ExtensionRequest, { readonly type: "SET_CONSENT" }>): Promise<ExtensionResponse<unknown>> {
    try {
      if (req.granted) {
        await this.store.ensureBarrierReady("grant-consent");
        const consent = await this.store.grantConsent(req.acknowledgedTermsVersion);
        return { ok: true, data: { granted: consent.granted, wipeGeneration: consent.wipeGeneration } };
      }
      this.extraction.abortAllInFlight();
      const epochId = this.nextId("epoch");
      const accountHint = await this.calendarClient.getConnectedAccountIdHint().catch(() => undefined);
      const summary = await this.store.revokeConsentAndWipe(epochId);
      await this.calendarClient.disconnect(epochId, undefined, accountHint).catch(() => null);
      await this.tabMessenger?.broadcastToZaloTabs({ type: "CLEAR_SUGGESTIONS" });
      return { ok: true, data: { granted: false, ...summary } };
    } catch (err) { return this.toStorageError(err); }
  }

  private async handleClearLocalData(req: Extract<ExtensionRequest, { readonly type: "CLEAR_LOCAL_DATA" }>): Promise<ExtensionResponse<unknown>> {
    try {
      if (req.scope === "watched_chats") this.extraction.abortAutomaticFlights(); else this.extraction.abortAllInFlight();
      const epochId = this.nextId("epoch");
      const needsDisc = req.scope === "credentials" || req.scope === "factory_reset";
      const accountHint = needsDisc ? await this.calendarClient.getConnectedAccountIdHint().catch(() => undefined) : undefined;
      const cleared = await this.store.clearScopedLocalData(req.scope, epochId);
      if (needsDisc) await this.calendarClient.disconnect(epochId, undefined, accountHint).catch(() => null);
      await this.tabMessenger?.broadcastToZaloTabs({ type: "CLEAR_SUGGESTIONS" });
      return { ok: true, data: { scope: req.scope, ...cleared } };
    } catch (err) { return this.toStorageError(err); }
  }

  private handleCreateCalendarEvent(req: Extract<ExtensionRequest, { readonly type: "CREATE_CALENDAR_EVENT" }>, sender: ClassifiedSender): Promise<ExtensionResponse<ContentCalendarSaveReply>> {
    return executeOrchestratedSaveOrUpdate({ store: this.store, calendarClient: this.calendarClient, nowMs: this.nowMs, awaitBootReconcile: () => this.bootReconcilePromise ?? Promise.resolve() }, req, sender);
  }

  private handleDeleteCalendarEvent(req: Extract<ExtensionRequest, { readonly type: "DELETE_CALENDAR_EVENT" }>, sender: ClassifiedSender): Promise<ExtensionResponse<ContentCalendarSaveReply>> {
    return executeOrchestratedDelete({ store: this.store, calendarClient: this.calendarClient, nowMs: this.nowMs, awaitBootReconcile: () => this.bootReconcilePromise ?? Promise.resolve() }, req, sender);
  }

  private async handleDismissSuggestion(req: Extract<ExtensionRequest, { readonly type: "DISMISS_SUGGESTION" }>, sender: ClassifiedSender): Promise<ExtensionResponse<{ readonly dismissed: true }>> {
    const res = await this.store.dismissSuggestionAtomic(req.suggestionId, sender.tabId, req.draftRevision);
    if (!res.ok) return { ok: false, error: { code: res.code, message: res.message, retryable: false } };
    if (res.committed) await this.store.recordMessageDedupeIfGenerationMatches(res.startGeneration, res.fingerprint, "dismissed");
    return { ok: true, data: { dismissed: true } };
  }
}
