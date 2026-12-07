import { isTrustworthyConversationId } from "../domain/conversation-identity.js";
import type { ExtensionRequest, ExtensionResponse } from "../domain/messages.js";
import { prepareAutomaticExtraction } from "../prefilter/pipeline.js";
import {
  AutoTriggerTracker, buildSaveResultPatch, filterRemainingFocusMessages, formatReferenceTimeIso,
  mergeBurstEvents, parseValidSuggestionReply, type ContentCalendarSaveReply, type ContentControllerOptions,
  type ContentExtractionReply, type ContentPushMessage, type ContentRuntimeMessenger
} from "./content-trigger-sync.js";
import { SuggestionCardController } from "./suggestion-card.js";
import { getLocalIsoOffset, SuggestionQueueStore } from "./suggestion-queue.js";
import { findFocusStartIndex } from "./dom-message-tracker.js";
import { ZaloDomAdapter, type MessagesRemovedEvent, type NewMessageWindowEvent } from "./zalo-dom-adapter.js";

export type { ContentCalendarSaveReply, ContentControllerOptions, ContentExtractionReply, ContentPushMessage, ContentRuntimeMessenger } from "./content-trigger-sync.js";
export const DEFAULT_AUTOMATIC_DEBOUNCE_MS = 2_500;

export class ContentRuntimeController {
  private readonly messenger: ContentRuntimeMessenger;
  private readonly nowMs: () => number;
  private readonly timezone: string;
  private readonly fallbackOffset: string;
  private readonly debounceMs: number;
  private readonly queue = new SuggestionQueueStore();
  private readonly autoTriggers = new AutoTriggerTracker();
  private readonly card: SuggestionCardController;
  private readonly adapter: ZaloDomAdapter;
  private unsubscribePush: (() => void) | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingBurst: NewMessageWindowEvent | null = null;
  private requestCounter = 0;
  private running = false;
  private lifecycleEpoch = 0;

  constructor(options: ContentControllerOptions) {
    this.messenger = options.messenger;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.timezone = options.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "Asia/Ho_Chi_Minh";
    this.fallbackOffset = options.fallbackOffset ?? getLocalIsoOffset(new Date(this.nowMs()));
    const rawDebounce = options.debounceMs;
    this.debounceMs = typeof rawDebounce === "number" && Number.isFinite(rawDebounce) && rawDebounce > 0 ? Math.floor(rawDebounce) : 0;
    this.card = new SuggestionCardController({
      doc: options.doc, queue: this.queue, fallbackOffset: this.fallbackOffset,
      callbacks: {
        onSave: (p) => { void this.runCalendarMutation(p.suggestionId, { version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: p.suggestionId, draftRevision: p.draftRevision, expectedChatId: p.expectedChatId, ...(p.saveMode !== undefined ? { saveMode: p.saveMode } : {}), ...(p.targetCalendarEventId !== undefined ? { targetCalendarEventId: p.targetCalendarEventId } : {}), draft: p.draft }); },
        onDelete: (p) => { void this.runCalendarMutation(p.suggestionId, { version: 1, type: "DELETE_CALENDAR_EVENT", ...p }); },
        onDismiss: (p) => { void this.handleDismiss(p); }
      }
    });
    this.adapter = new ZaloDomAdapter({
      root: options.doc, selectors: options.selectors, nowMs: this.nowMs, scrollSuppressMs: options.scrollSuppressMs,
      onNewMessageWindow: (evt) => this.scheduleOrRunExtraction(evt),
      onMessagesRemoved: (evt) => { void this.handleMessagesRemoved(evt); },
      onChatChanged: (evt) => {
        if (!this.running) return;
        this.clearPendingDebounce();
        this.autoTriggers.clearForChatSwitch(evt.nextChatId);
        this.queue.clearForChatSwitch(evt.nextChatId);
        this.card.render();
      }
    });
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lifecycleEpoch += 1;
    this.adapter.start();
    if (this.messenger.onPushMessage !== undefined && this.unsubscribePush === null) {
      this.unsubscribePush = this.messenger.onPushMessage((msg) => this.handlePushMessage(msg));
    }
  }

  stop(): void {
    this.running = false;
    this.lifecycleEpoch += 1;
    this.clearPendingDebounce();
    this.adapter.stop();
    this.unsubscribePush?.();
    this.unsubscribePush = null;
    this.autoTriggers.clearAll();
    this.queue.clearAll();
    this.card.unmount();
  }

  getQueue(): SuggestionQueueStore { return this.queue; }
  getCard(): SuggestionCardController { return this.card; }
  getAdapter(): ZaloDomAdapter { return this.adapter; }

  private clearPendingDebounce(): void {
    if (this.debounceTimer !== null) { clearTimeout(this.debounceTimer); this.debounceTimer = null; }
    this.pendingBurst = null;
  }

  private scheduleOrRunExtraction(evt: NewMessageWindowEvent): void {
    if (!this.running) return;
    if (this.debounceMs === 0) { void this.handleNewMessageWindow(evt); return; }
    this.pendingBurst = mergeBurstEvents(this.pendingBurst, evt);
    if (this.debounceTimer !== null) clearTimeout(this.debounceTimer);
    const capturedLifecycle = this.lifecycleEpoch;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      const burst = this.pendingBurst;
      this.pendingBurst = null;
      if (!this.running || this.lifecycleEpoch !== capturedLifecycle || burst === null) return;
      const msgs = this.adapter.getWindowMessages(burst.chatId);
      const activeMsgs = msgs.length > 0 ? msgs : burst.messages;
      const nextIdx = burst.focusMessages?.[0] !== undefined ? findFocusStartIndex(activeMsgs, burst.focusMessages[0]) : burst.focusFromIndex;
      void this.handleNewMessageWindow({ ...burst, messages: activeMsgs, latestMessage: activeMsgs[activeMsgs.length - 1] ?? burst.latestMessage, ...(nextIdx !== undefined ? { focusFromIndex: nextIdx } : {}) });
    }, this.debounceMs);
  }

  private async handleMessagesRemoved(evt: MessagesRemovedEvent): Promise<void> {
    if (!this.running || this.adapter.getChatSwitchEpoch() !== evt.chatSwitchEpoch) return;
    if (this.pendingBurst !== null && this.pendingBurst.chatId === evt.chatId) {
      const remaining = filterRemainingFocusMessages(this.pendingBurst.focusMessages ?? [this.pendingBurst.latestMessage], evt.removedMessages);
      if (remaining.length === 0) this.clearPendingDebounce();
      else this.pendingBurst = { ...this.pendingBurst, focusMessages: remaining };
    }
    const toDismiss = this.autoTriggers.findMatchesForRemoval(evt);
    if (toDismiss.length === 0) return;
    for (const m of toDismiss) { this.autoTriggers.delete(m.suggestionId); this.queue.remove(m.suggestionId); }
    this.card.render();
    await Promise.allSettled(toDismiss.map((m) => this.messenger.sendMessage<unknown>({ version: 1, type: "DISMISS_SUGGESTION", suggestionId: m.suggestionId, draftRevision: m.draftRevision })));
  }

  private handlePushMessage(msg: ContentPushMessage): void {
    if (!this.running) return;
    if (msg.type === "PUSH_NOTICE" && msg.notice !== undefined) { this.card.showNotice(msg.notice.message, msg.notice.tone); return; }
    if (msg.type === "CLEAR_SUGGESTIONS") {
      if (msg.chatId !== undefined) this.queue.clearMatching((i) => i.origin === "automatic" && i.chatId === msg.chatId && i.status !== "saved" && i.status !== "saving");
      else { this.autoTriggers.clearAll(); this.queue.clearAll(); this.card.clearNotice(false); }
      this.card.render(); return;
    }
    if (msg.type === "PUSH_SUGGESTION" && msg.item !== undefined) {
      if (msg.item.origin === "automatic" && msg.item.chatId !== null && msg.item.chatId !== this.adapter.getActiveChatId()) return;
      if (msg.item.status === "saving" || msg.item.status === "saved") this.autoTriggers.markProtected(msg.item.suggestionId);
      else if (msg.item.origin === "automatic") this.autoTriggers.recordSuggestion(msg.item.suggestionId, msg.item.draftRevision, msg.item.chatId, msg.item.draft.sourceSnippet, []);
      this.card.clearNotice(false); this.queue.enqueue(msg.item); this.card.render();
    }
  }

  async handleNewMessageWindow(evt: NewMessageWindowEvent): Promise<void> {
    if (!this.running || !isTrustworthyConversationId(evt.chatId) || this.adapter.getActiveChatIdentityStatus() !== "verified") return;
    const capturedLifecycle = this.lifecycleEpoch;
    const prefiltered = await prepareAutomaticExtraction({ chatId: evt.chatId, messages: evt.messages, ...(evt.focusFromIndex !== undefined ? { focusFromIndex: evt.focusFromIndex } : {}) });
    if (!prefiltered.shouldExtract || !this.running || this.lifecycleEpoch !== capturedLifecycle) return;
    if (this.adapter.getChatSwitchEpoch() !== evt.chatSwitchEpoch || this.adapter.getActiveChatId() !== evt.chatId) return;
    const adjFocusIdx = prefiltered.mappedFocusFromIndex ?? 0;
    this.requestCounter += 1;
    let response: ExtensionResponse<ContentExtractionReply>;
    try {
      response = await this.messenger.sendMessage<ContentExtractionReply>({
        version: 1, type: "EXTRACT_AUTOMATIC", requestId: `req_${this.nowMs()}_${this.requestCounter}`,
        chatId: prefiltered.chatId, messages: [...prefiltered.messages],
        ...(adjFocusIdx > 0 && adjFocusIdx < prefiltered.messages.length ? { focusFromIndex: adjFocusIdx } : {}),
        referenceTimeISO: formatReferenceTimeIso(this.nowMs(), this.fallbackOffset), timezone: this.timezone
      });
    } catch { return; }
    if (!this.running || this.lifecycleEpoch !== capturedLifecycle || this.adapter.getChatSwitchEpoch() !== evt.chatSwitchEpoch || this.adapter.getActiveChatId() !== evt.chatId) return;
    const parsed = parseValidSuggestionReply(response, evt.chatId);
    if (parsed === null) return;
    if (parsed.origin === "automatic") {
      this.autoTriggers.recordSuggestion(parsed.suggestionId, parsed.draftRevision, evt.chatId, parsed.draft.sourceSnippet, evt.focusMessages ?? [evt.latestMessage]);
    }
    this.queue.enqueue({
      suggestionId: parsed.suggestionId, draftRevision: parsed.draftRevision, chatId: evt.chatId, origin: parsed.origin,
      draft: parsed.draft, confidence: parsed.confidence, status: "suggested", errorMessage: null, fallbackTemplateUrl: null, htmlLink: null,
      ...(parsed.targetEvent !== undefined ? { targetEvent: parsed.targetEvent } : {}), ...(parsed.candidateTargets !== undefined ? { candidateTargets: parsed.candidateTargets } : {}), ...(parsed.matchMetadata !== undefined ? { matchMetadata: parsed.matchMetadata } : {}), ...(parsed.semanticLifecycle !== undefined ? { semanticLifecycle: parsed.semanticLifecycle } : {})
    });
    this.card.render();
  }

  private async runCalendarMutation(suggestionId: string, req: ExtensionRequest): Promise<void> {
    if (!this.running) return;
    const capturedLifecycle = this.lifecycleEpoch;
    this.autoTriggers.markProtected(suggestionId);
    if (this.queue.update(suggestionId, { status: "saving", errorMessage: null })) this.card.render();
    try {
      const res = await this.messenger.sendMessage<ContentCalendarSaveReply>(req);
      if (!this.running || this.lifecycleEpoch !== capturedLifecycle) return;
      const result = buildSaveResultPatch(res);
      if (!result.savedOk) this.autoTriggers.unmarkProtected(suggestionId);
      if (this.queue.update(suggestionId, result.patch)) this.card.render();
    } catch {
      this.autoTriggers.unmarkProtected(suggestionId);
      if (this.running && this.lifecycleEpoch === capturedLifecycle && this.queue.update(suggestionId, { status: "failed", errorMessage: "Không thể kết nối Service Worker", fallbackTemplateUrl: null })) this.card.render();
    }
  }

  private async handleDismiss(payload: { readonly suggestionId: string; readonly draftRevision: number }): Promise<void> {
    this.autoTriggers.delete(payload.suggestionId);
    this.queue.remove(payload.suggestionId);
    this.card.render();
    try { await this.messenger.sendMessage<unknown>({ version: 1, type: "DISMISS_SUGGESTION", suggestionId: payload.suggestionId, draftRevision: payload.draftRevision }); } catch { /* best-effort SW notification */ }
  }
}
