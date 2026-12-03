import type { ExtensionRequest, ExtensionResponse } from "../domain/messages.js";
import { EventDraftSchema, ExtractionSourceSchema, type CompleteEventDraft, type EventDraft, type ExtractionSource } from "../domain/schemas.js";
import { prepareAutomaticExtraction } from "../prefilter/pipeline.js";
import type { ZaloDomSelectors } from "./dom-selectors.js";
import { SuggestionCardController } from "./suggestion-card.js";
import { getLocalIsoOffset, SuggestionQueueStore, type QueuedSuggestionItem } from "./suggestion-queue.js";
import { ZaloDomAdapter, type NewMessageWindowEvent } from "./zalo-dom-adapter.js";

export interface ContentExtractionReply {
  readonly status: "suggested" | "not_found" | "skipped";
  readonly suggestionId?: string;
  readonly draftRevision?: number;
  readonly chatId?: string | null;
  readonly origin?: ExtractionSource;
  readonly draft?: EventDraft;
  readonly confidence?: number | null;
}

export interface ContentCalendarSaveReply {
  readonly saved?: boolean;
  readonly calendarEventId?: string;
  readonly htmlLink?: string | null;
  readonly fallbackTemplateUrl?: string | null;
  readonly errorMessage?: string | null;
}

export interface ContentPushMessage {
  readonly type: "PUSH_SUGGESTION" | "CLEAR_SUGGESTIONS";
  readonly item?: QueuedSuggestionItem;
  readonly chatId?: string;
}

export interface ContentRuntimeMessenger {
  sendMessage<T>(message: ExtensionRequest): Promise<ExtensionResponse<T>>;
  onPushMessage?(listener: (message: ContentPushMessage) => void): () => void;
}

export interface ContentControllerOptions {
  readonly doc: Document;
  readonly messenger: ContentRuntimeMessenger;
  readonly selectors?: ZaloDomSelectors;
  readonly nowMs?: () => number;
  readonly timezone?: string;
  readonly fallbackOffset?: string;
  readonly scrollSuppressMs?: number;
}

function formatReferenceTimeIso(nowMs: number, offset: string): string {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(offset);
  const offsetMin = m ? (m[1] === "+" ? 1 : -1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  const d = new Date(nowMs + offsetMin * 60_000);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}${offset}`;
}

export class ContentRuntimeController {
  private readonly messenger: ContentRuntimeMessenger;
  private readonly nowMs: () => number;
  private readonly timezone: string;
  private readonly fallbackOffset: string;
  private readonly queue = new SuggestionQueueStore();
  private readonly card: SuggestionCardController;
  private readonly adapter: ZaloDomAdapter;
  private unsubscribePush: (() => void) | null = null;
  private requestCounter = 0;
  private running = false;
  private lifecycleEpoch = 0;

  constructor(options: ContentControllerOptions) {
    this.messenger = options.messenger;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.timezone = options.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "Asia/Ho_Chi_Minh";
    this.fallbackOffset = options.fallbackOffset ?? getLocalIsoOffset(new Date(this.nowMs()));
    this.card = new SuggestionCardController({
      doc: options.doc, queue: this.queue, fallbackOffset: this.fallbackOffset,
      callbacks: { onSave: (p) => { void this.handleSave(p); }, onDismiss: (p) => { void this.handleDismiss(p); } }
    });
    this.adapter = new ZaloDomAdapter({
      root: options.doc, selectors: options.selectors, nowMs: this.nowMs, scrollSuppressMs: options.scrollSuppressMs,
      onNewMessageWindow: (evt) => { void this.handleNewMessageWindow(evt); },
      onChatChanged: (evt) => {
        if (!this.running) return;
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
    this.adapter.stop();
    this.unsubscribePush?.();
    this.unsubscribePush = null;
    this.queue.clearAll();
    this.card.unmount();
  }

  getQueue(): SuggestionQueueStore { return this.queue; }
  getCard(): SuggestionCardController { return this.card; }
  getAdapter(): ZaloDomAdapter { return this.adapter; }

  private handlePushMessage(msg: ContentPushMessage): void {
    if (!this.running) return;
    if (msg.type === "CLEAR_SUGGESTIONS") {
      if (msg.chatId !== undefined) {
        this.queue.clearMatching((item) => item.origin === "automatic" && item.chatId === msg.chatId && item.status !== "saved" && item.status !== "saving");
      } else {
        this.queue.clearAll();
      }
      this.card.render();
      return;
    }
    if (msg.type === "PUSH_SUGGESTION" && msg.item !== undefined) {
      if (msg.item.origin === "automatic" && msg.item.chatId !== null && msg.item.chatId !== this.adapter.getActiveChatId()) return;
      this.queue.enqueue(msg.item);
      this.card.render();
    }
  }

  async handleNewMessageWindow(evt: NewMessageWindowEvent): Promise<void> {
    if (!this.running) return;
    const capturedLifecycle = this.lifecycleEpoch;
    const prefiltered = await prepareAutomaticExtraction({ chatId: evt.chatId, messages: evt.messages });
    if (!prefiltered.shouldExtract || !this.running || this.lifecycleEpoch !== capturedLifecycle) return;
    if (this.adapter.getChatSwitchEpoch() !== evt.chatSwitchEpoch || this.adapter.getActiveChatId() !== evt.chatId) return;

    this.requestCounter += 1;
    let response: ExtensionResponse<ContentExtractionReply>;
    try {
      response = await this.messenger.sendMessage<ContentExtractionReply>({
        version: 1, type: "EXTRACT_AUTOMATIC", requestId: `req_${this.nowMs()}_${this.requestCounter}`,
        chatId: prefiltered.chatId, messages: [...prefiltered.messages],
        referenceTimeISO: formatReferenceTimeIso(this.nowMs(), this.fallbackOffset), timezone: this.timezone
      });
    } catch { return; }
    if (!this.running || this.lifecycleEpoch !== capturedLifecycle) return;
    if (this.adapter.getChatSwitchEpoch() !== evt.chatSwitchEpoch || this.adapter.getActiveChatId() !== evt.chatId) return;
    if (!response.ok || response.data.status !== "suggested" || typeof response.data.suggestionId !== "string" || response.data.suggestionId.trim().length === 0) return;
    if (response.data.chatId !== undefined && response.data.chatId !== null && response.data.chatId !== evt.chatId) return;
    const parsedDraft = EventDraftSchema.safeParse(response.data.draft);
    if (!parsedDraft.success) return;
    const parsedOrigin = response.data.origin !== undefined ? ExtractionSourceSchema.safeParse(response.data.origin) : null;
    const rev = typeof response.data.draftRevision === "number" && Number.isInteger(response.data.draftRevision) && response.data.draftRevision >= 0 ? response.data.draftRevision : 0;

    this.queue.enqueue({
      suggestionId: response.data.suggestionId, draftRevision: rev, chatId: evt.chatId,
      origin: parsedOrigin?.success ? parsedOrigin.data : "automatic", draft: parsedDraft.data,
      confidence: typeof response.data.confidence === "number" ? response.data.confidence : null,
      status: "suggested", errorMessage: null, fallbackTemplateUrl: null, htmlLink: null
    });
    this.card.render();
  }

  private async handleSave(payload: { readonly suggestionId: string; readonly draftRevision: number; readonly expectedChatId: string | null; readonly draft: CompleteEventDraft }): Promise<void> {
    if (!this.running) return;
    const capturedLifecycle = this.lifecycleEpoch;
    if (this.queue.update(payload.suggestionId, { status: "saving", errorMessage: null })) this.card.render();
    try {
      const res = await this.messenger.sendMessage<ContentCalendarSaveReply>({
        version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: payload.suggestionId,
        draftRevision: payload.draftRevision, expectedChatId: payload.expectedChatId, draft: payload.draft
      });
      if (!this.running || this.lifecycleEpoch !== capturedLifecycle) return;
      const patch = res.ok && res.data.saved !== false && !res.data.errorMessage
        ? { status: "saved" as const, htmlLink: res.data.htmlLink ?? null, fallbackTemplateUrl: null, errorMessage: null }
        : res.ok
          ? { status: "failed" as const, errorMessage: res.data.errorMessage ?? "Lưu lịch thất bại", fallbackTemplateUrl: res.data.fallbackTemplateUrl ?? null }
          : { status: "failed" as const, errorMessage: res.error.message, fallbackTemplateUrl: null };
      if (this.queue.update(payload.suggestionId, patch)) this.card.render();
    } catch {
      if (this.running && this.lifecycleEpoch === capturedLifecycle && this.queue.update(payload.suggestionId, { status: "failed", errorMessage: "Không thể kết nối Service Worker", fallbackTemplateUrl: null })) {
        this.card.render();
      }
    }
  }

  private async handleDismiss(payload: { readonly suggestionId: string; readonly draftRevision: number }): Promise<void> {
    this.queue.remove(payload.suggestionId);
    this.card.render();
    try {
      await this.messenger.sendMessage<unknown>({ version: 1, type: "DISMISS_SUGGESTION", suggestionId: payload.suggestionId, draftRevision: payload.draftRevision });
    } catch { /* best-effort SW notification */ }
  }
}
