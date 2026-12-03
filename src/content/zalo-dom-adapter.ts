import type { ChatMessage } from "../domain/schemas.js";
import { SingleChatWindowBuffer } from "../prefilter/context-window.js";
import {
  collectPrependedNodes, DEFAULT_ZALO_SELECTORS, extractActiveChatDescriptor, extractMessageFromElement,
  findMessageElements, findMessageListElement, isDescendantOfAny, isNearListBottom,
  type ActiveChatDescriptor, type ZaloDomSelectors
} from "./dom-selectors.js";

const DEFAULT_SCROLL_SUPPRESS_MS = 800;
const MAX_SCROLL_SUPPRESS_MS = 5_000;
const BOTTOM_PROXIMITY_PX = 80;
const HISTORICAL_TS_SKEW_MS = 5_000;
const DOCUMENT_POSITION_FOLLOWING = 4;

export interface ChatSwitchEvent {
  readonly previousChatId: string | null;
  readonly nextChatId: string | null;
  readonly label: string | null;
  readonly chatSwitchEpoch: number;
}
export interface NewMessageWindowEvent {
  readonly chatId: string;
  readonly label: string;
  readonly chatSwitchEpoch: number;
  readonly latestMessage: ChatMessage;
  readonly messages: readonly ChatMessage[];
}
export interface ZaloDomAdapterOptions {
  readonly root: Document | Element;
  readonly selectors?: ZaloDomSelectors;
  readonly nowMs?: () => number;
  readonly scrollSuppressMs?: number;
  readonly onNewMessageWindow: (event: NewMessageWindowEvent) => void;
  readonly onChatChanged?: (event: ChatSwitchEvent) => void;
}

export class ZaloDomAdapter {
  private readonly root: Document | Element;
  private readonly selectors: ZaloDomSelectors;
  private readonly nowMs: () => number;
  private readonly scrollSuppressMs: number;
  private readonly onNewMessageWindow: (event: NewMessageWindowEvent) => void;
  private readonly onChatChanged: ((event: ChatSwitchEvent) => void) | undefined;
  private readonly windowBuffer = new SingleChatWindowBuffer();
  private observer: MutationObserver | null = null;
  private observedListEl: Element | null = null;
  private activeChat: ActiveChatDescriptor | null = null;
  private chatSwitchEpoch = 0;
  private seenElements = new WeakSet<Element>();
  private seenMessageIds = new Set<string>();
  private lastKnownBottomEl: Element | null = null;
  private latestExplicitTsMs: number | null = null;
  private baselineSeededAtMs = 0;
  private awaitingEmptyChatHydration = false;
  private lastScrollTop = 0;
  private lastScrollUpAtMs = -Infinity;
  private wasNearBottom = true;
  private readonly boundScrollHandler: () => void;

  constructor(options: ZaloDomAdapterOptions) {
    this.root = options.root;
    this.selectors = options.selectors ?? DEFAULT_ZALO_SELECTORS;
    this.nowMs = options.nowMs ?? (() => Date.now());
    const raw = options.scrollSuppressMs;
    this.scrollSuppressMs = typeof raw === "number" && Number.isFinite(raw) ? Math.min(MAX_SCROLL_SUPPRESS_MS, Math.max(0, Math.floor(raw))) : DEFAULT_SCROLL_SUPPRESS_MS;
    this.onNewMessageWindow = options.onNewMessageWindow;
    this.onChatChanged = options.onChatChanged;
    this.boundScrollHandler = () => {
      if (this.observedListEl === null) return;
      const top = this.observedListEl.scrollTop;
      if (top < this.lastScrollTop) this.lastScrollUpAtMs = this.nowMs();
      this.lastScrollTop = top;
      this.wasNearBottom = isNearListBottom(this.observedListEl, BOTTOM_PROXIMITY_PX);
    };
  }

  start(): void {
    if (this.observer !== null) return;
    this.syncActiveChat(true);
    const doc = this.root.nodeType === 9 ? (this.root as Document) : this.root.ownerDocument;
    const MutationObs = doc?.defaultView?.MutationObserver ?? globalThis.MutationObserver;
    const target = this.root.nodeType === 9 ? (this.root as Document).body ?? this.root : this.root;
    this.observer = new MutationObs((mutations) => this.handleMutations(mutations));
    this.observer.observe(target, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-chat-id"] });
  }
  stop(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.observedListEl?.removeEventListener("scroll", this.boundScrollHandler);
    this.observedListEl = null;
  }
  getActiveChatId(): string | null { return this.activeChat?.chatId ?? null; }
  getActiveChatLabel(): string | null { return this.activeChat?.label ?? null; }
  getChatSwitchEpoch(): number { return this.chatSwitchEpoch; }
  isAdapterHealthy(): boolean { return this.activeChat !== null && findMessageListElement(this.root, this.selectors) !== null; }

  private attachScrollListener(listEl: Element | null): boolean {
    if (listEl === this.observedListEl) return false;
    this.observedListEl?.removeEventListener("scroll", this.boundScrollHandler);
    this.observedListEl = listEl;
    if (listEl !== null) {
      this.lastScrollTop = listEl.scrollTop;
      this.wasNearBottom = isNearListBottom(listEl, BOTTOM_PROXIMITY_PX);
      listEl.addEventListener("scroll", this.boundScrollHandler, { passive: true });
    }
    return true;
  }

  private resetAndSeed(elements: readonly Element[], chatId: string | null): void {
    this.seenElements = new WeakSet<Element>();
    this.seenMessageIds.clear();
    this.lastKnownBottomEl = null;
    this.latestExplicitTsMs = null;
    if (chatId === null) { this.awaitingEmptyChatHydration = false; return; }
    this.windowBuffer.clearChat(chatId);
    for (const el of elements) {
      const extracted = extractMessageFromElement(el, chatId, this.nowMs(), this.selectors);
      if (extracted === null) continue;
      this.seenElements.add(el);
      if (extracted.message.sourceMessageId !== undefined) this.seenMessageIds.add(extracted.message.sourceMessageId);
      if (extracted.hasExplicitTimestamp) this.latestExplicitTsMs = Math.max(this.latestExplicitTsMs ?? -1, extracted.message.timestampMs);
      this.windowBuffer.push(extracted.message);
      this.lastKnownBottomEl = el;
    }
    this.awaitingEmptyChatHydration = elements.length === 0;
  }

  syncActiveChat(initial = false): boolean {
    const nextChat = extractActiveChatDescriptor(this.root, this.selectors);
    const prevId = this.activeChat?.chatId ?? null;
    const nextId = nextChat?.chatId ?? null;
    if (!initial && prevId === nextId) return false;
    this.activeChat = nextChat;
    if (!initial) this.chatSwitchEpoch += 1;
    this.lastScrollUpAtMs = -Infinity;
    this.baselineSeededAtMs = this.nowMs();
    const listEl = findMessageListElement(this.root, this.selectors);
    this.attachScrollListener(listEl);
    this.resetAndSeed(nextChat !== null && listEl !== null ? findMessageElements(listEl, this.selectors) : [], nextId);
    if (!initial) this.onChatChanged?.({ previousChatId: prevId, nextChatId: nextId, label: nextChat?.label ?? null, chatSwitchEpoch: this.chatSwitchEpoch });
    return true;
  }

  private isHistoricalInsertion(el: Element, listEl: Element, hasExplicitTs: boolean, tsMs: number): boolean {
    if (this.lastKnownBottomEl !== null && this.lastKnownBottomEl.isConnected && (el.compareDocumentPosition(this.lastKnownBottomEl) & DOCUMENT_POSITION_FOLLOWING) !== 0) return true;
    if (hasExplicitTs && this.latestExplicitTsMs !== null && tsMs < this.latestExplicitTsMs) return true;
    if (hasExplicitTs && this.latestExplicitTsMs === null && tsMs < this.baselineSeededAtMs - HISTORICAL_TS_SKEW_MS) return true;
    if (this.nowMs() - this.lastScrollUpAtMs <= this.scrollSuppressMs) return true;
    const adjustedScrollable = Math.max(0, listEl.scrollHeight - listEl.clientHeight - ((el as HTMLElement).offsetHeight || 0));
    return !this.wasNearBottom && adjustedScrollable > BOTTOM_PROXIMITY_PX && listEl.scrollTop < adjustedScrollable - BOTTOM_PROXIMITY_PX;
  }

  private handleMutations(mutations: readonly MutationRecord[]): void {
    if (this.syncActiveChat(false) || this.activeChat === null) return;
    const listEl = findMessageListElement(this.root, this.selectors);
    if (listEl === null) return;
    const listSwapped = this.attachScrollListener(listEl);
    const allElements = findMessageElements(listEl, this.selectors);
    if (listSwapped || (this.lastKnownBottomEl !== null && !this.lastKnownBottomEl.isConnected)) {
      this.resetAndSeed(allElements, this.activeChat.chatId);
      return;
    }
    const prepended = collectPrependedNodes(mutations, this.seenElements, this.selectors);
    const chat = this.activeChat;
    const unseen = allElements.filter((el) => !this.seenElements.has(el));
    if (this.awaitingEmptyChatHydration && unseen.length > 1) {
      this.resetAndSeed(unseen, chat.chatId);
      this.awaitingEmptyChatHydration = false;
      return;
    }
    this.awaitingEmptyChatHydration = false;
    for (const el of unseen) {
      const extracted = extractMessageFromElement(el, chat.chatId, this.nowMs(), this.selectors);
      if (extracted === null) continue;
      this.seenElements.add(el);
      const msg = extracted.message;
      if (msg.sourceMessageId !== undefined && this.seenMessageIds.has(msg.sourceMessageId)) continue;
      if (msg.sourceMessageId !== undefined) this.seenMessageIds.add(msg.sourceMessageId);
      if (isDescendantOfAny(el, prepended, listEl) || this.isHistoricalInsertion(el, listEl, extracted.hasExplicitTimestamp, msg.timestampMs)) {
        if (this.lastKnownBottomEl === null) {
          this.lastKnownBottomEl = el;
          if (extracted.hasExplicitTimestamp) this.latestExplicitTsMs = msg.timestampMs;
          this.windowBuffer.push(msg);
        }
        continue;
      }
      this.lastKnownBottomEl = el;
      if (extracted.hasExplicitTimestamp) this.latestExplicitTsMs = Math.max(this.latestExplicitTsMs ?? -1, msg.timestampMs);
      this.onNewMessageWindow({ chatId: chat.chatId, label: chat.label, chatSwitchEpoch: this.chatSwitchEpoch, latestMessage: msg, messages: this.windowBuffer.push(msg).messages });
    }
  }
}
