import type { ConversationIdentityStatus } from "../domain/conversation-identity.js";
import type { ChatMessage } from "../domain/schemas.js";
import { SingleChatWindowBuffer } from "../prefilter/context-window.js";
import {
  DomMessageTracker, findFocusStartIndex, type ChatSwitchEvent, type ExtractDomMessageFn,
  type MessagesRemovedEvent, type NewMessageWindowEvent, type TrackerSyncResult, type ZaloDomAdapterOptions
} from "./dom-message-tracker.js";
import {
  CHAT_IDENTITY_OBSERVED_ATTRIBUTES, collectPrependedNodes, DEFAULT_ZALO_SELECTORS, extractActiveChatDescriptor,
  extractMessageFromElement, findMessageElements, findMessageListElement, findScrollContainerElement, isDescendantOfAny,
  isNearListBottom, type ActiveChatDescriptor, type ZaloDomSelectors
} from "./dom-selectors.js";

export type { ChatSwitchEvent, MessagesRemovedEvent, NewMessageWindowEvent, ZaloDomAdapterOptions } from "./dom-message-tracker.js";

const DEFAULT_SCROLL_SUPPRESS_MS = 800;
const MAX_SCROLL_SUPPRESS_MS = 5_000;
const BOTTOM_PROXIMITY_PX = 80;
const HISTORICAL_TS_SKEW_MS = 5_000;
const DOCUMENT_POSITION_FOLLOWING = 4;

export class ZaloDomAdapter {
  private readonly root: Document | Element;
  private readonly selectors: ZaloDomSelectors;
  private readonly nowMs: () => number;
  private readonly scrollSuppressMs: number;
  private readonly onNewMessageWindow: (event: NewMessageWindowEvent) => void;
  private readonly onMessagesRemoved: ((event: MessagesRemovedEvent) => void) | undefined;
  private readonly onChatChanged: ((event: ChatSwitchEvent) => void) | undefined;
  private readonly windowBuffer = new SingleChatWindowBuffer();
  private readonly tracker = new DomMessageTracker();
  private readonly extractFn: ExtractDomMessageFn;
  private observer: MutationObserver | null = null;
  private observedListEl: Element | null = null;
  private observedScrollEl: Element | null = null;
  private activeChat: ActiveChatDescriptor | null = null;
  private chatSwitchEpoch = 0;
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
    this.onMessagesRemoved = options.onMessagesRemoved;
    this.onChatChanged = options.onChatChanged;
    this.extractFn = (el, chatId, nowMs) => extractMessageFromElement(el, chatId, nowMs, this.selectors);
    this.boundScrollHandler = () => {
      if (this.observedScrollEl === null) return;
      if (this.observedScrollEl.scrollTop < this.lastScrollTop) this.lastScrollUpAtMs = this.nowMs();
      this.lastScrollTop = this.observedScrollEl.scrollTop;
      this.wasNearBottom = isNearListBottom(this.observedScrollEl, BOTTOM_PROXIMITY_PX);
    };
  }
  start(): void {
    if (this.observer !== null) return;
    this.syncActiveChat(true);
    const doc = this.root.nodeType === 9 ? (this.root as Document) : this.root.ownerDocument;
    const MutationObs = doc?.defaultView?.MutationObserver ?? globalThis.MutationObserver;
    this.observer = new MutationObs((mutations) => this.handleMutations(mutations));
    this.observer.observe(this.root.nodeType === 9 ? (this.root as Document).body ?? this.root : this.root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [...CHAT_IDENTITY_OBSERVED_ATTRIBUTES] });
  }
  stop(): void { this.observer?.disconnect(); this.observer = null; this.observedScrollEl?.removeEventListener("scroll", this.boundScrollHandler); this.observedScrollEl = null; this.observedListEl = null; }
  getActiveChatId(): string | null { return this.activeChat?.identityStatus === "verified" ? this.activeChat.chatId : null; }
  getActiveChatLabel(): string | null { return this.activeChat?.label ?? null; }
  getActiveChatIdentityStatus(): ConversationIdentityStatus | null { return this.activeChat?.identityStatus ?? null; }
  getActiveChatDescriptor(): ActiveChatDescriptor | null { return this.activeChat; }
  getChatSwitchEpoch(): number { return this.chatSwitchEpoch; }
  getWindowMessages(chatId: string): readonly ChatMessage[] { return this.windowBuffer.getWindow(chatId).messages; }
  isAdapterHealthy(): boolean { return this.activeChat?.identityStatus === "verified" && findMessageListElement(this.root, this.selectors) !== null; }
  private attachScrollListener(listEl: Element | null): boolean {
    const nextScrollEl = listEl !== null ? findScrollContainerElement(listEl) : null;
    if (listEl === this.observedListEl && nextScrollEl === this.observedScrollEl) return false;
    const listChanged = listEl !== this.observedListEl;
    this.observedScrollEl?.removeEventListener("scroll", this.boundScrollHandler);
    this.observedListEl = listEl;
    this.observedScrollEl = nextScrollEl;
    if (nextScrollEl !== null) {
      this.lastScrollTop = nextScrollEl.scrollTop;
      this.wasNearBottom = isNearListBottom(nextScrollEl, BOTTOM_PROXIMITY_PX);
      nextScrollEl.addEventListener("scroll", this.boundScrollHandler, { passive: true });
    }
    return listChanged;
  }
  private resetAndSeed(elements: readonly Element[], chatId: string | null): void {
    this.tracker.reset(elements, chatId ?? "", this.nowMs(), this.extractFn);
    this.seenMessageIds.clear();
    this.lastKnownBottomEl = null;
    this.latestExplicitTsMs = null;
    if (chatId === null) { this.awaitingEmptyChatHydration = false; return; }
    this.windowBuffer.clearChat(chatId);
    for (const el of elements) {
      const entry = this.tracker.getTrackedEntry(el);
      if (entry === undefined) continue;
      if (entry.message.sourceMessageId !== undefined) this.seenMessageIds.add(entry.message.sourceMessageId);
      if (entry.hasExplicitTimestamp) this.latestExplicitTsMs = Math.max(this.latestExplicitTsMs ?? -1, entry.message.timestampMs);
      this.windowBuffer.push(entry.message);
      this.lastKnownBottomEl = el;
    }
    this.awaitingEmptyChatHydration = this.tracker.getTrackedCount() === 0;
  }
  syncActiveChat(initial = false): boolean {
    const nextChat = extractActiveChatDescriptor(this.root, this.selectors);
    const prevId = this.activeChat?.identityStatus === "verified" ? this.activeChat.chatId : null;
    const nextId = nextChat?.identityStatus === "verified" ? nextChat.chatId : null;
    if (!initial && prevId === nextId) { this.activeChat = nextChat; return false; }
    if (!initial && prevId !== null) this.windowBuffer.clearChat(prevId);
    this.activeChat = nextChat;
    if (!initial) this.chatSwitchEpoch += 1;
    this.lastScrollUpAtMs = -Infinity;
    this.baselineSeededAtMs = this.nowMs();
    const listEl = findMessageListElement(this.root, this.selectors);
    this.attachScrollListener(listEl);
    this.resetAndSeed(nextId !== null && listEl !== null ? findMessageElements(listEl, this.selectors) : [], nextId);
    if (!initial) this.onChatChanged?.({ previousChatId: prevId, nextChatId: nextId, nextIdentityStatus: nextChat?.identityStatus ?? null, label: nextChat?.label ?? null, chatSwitchEpoch: this.chatSwitchEpoch });
    return true;
  }

  private recordLiveElement(el: Element, hasExplicitTs: boolean, msg: ChatMessage): void {
    this.lastKnownBottomEl = el;
    if (hasExplicitTs) this.latestExplicitTsMs = Math.max(this.latestExplicitTsMs ?? -1, msg.timestampMs);
    this.windowBuffer.push(msg);
  }
  private isHistoricalInsertion(el: Element, listEl: Element, hasExplicitTs: boolean, tsMs: number): boolean {
    if (this.lastKnownBottomEl !== null && this.lastKnownBottomEl.isConnected && (el.compareDocumentPosition(this.lastKnownBottomEl) & DOCUMENT_POSITION_FOLLOWING) !== 0) return true;
    if (hasExplicitTs && this.latestExplicitTsMs !== null && tsMs < this.latestExplicitTsMs) return true;
    if (hasExplicitTs && this.latestExplicitTsMs === null && tsMs < this.baselineSeededAtMs - HISTORICAL_TS_SKEW_MS) return true;
    if (this.nowMs() - this.lastScrollUpAtMs <= this.scrollSuppressMs) return true;
    const scrollEl = this.observedScrollEl ?? listEl;
    const adjustedScrollable = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight - ((el as HTMLElement).offsetHeight || 0));
    return !this.wasNearBottom && adjustedScrollable > BOTTOM_PROXIMITY_PX && scrollEl.scrollTop < adjustedScrollable - BOTTOM_PROXIMITY_PX;
  }
  private applyRemovals(removed: readonly ChatMessage[], allElements: readonly Element[], chatId: string): void {
    const messageIds = new Set<string>(), normalizedTexts: string[] = [];
    for (const msg of removed) {
      if (msg.sourceMessageId !== undefined) { this.seenMessageIds.delete(msg.sourceMessageId); messageIds.add(msg.sourceMessageId); } else normalizedTexts.push(msg.text);
    }
    this.windowBuffer.removeMessages(chatId, { messageIds, normalizedTexts });
    this.lastKnownBottomEl = [...allElements].reverse().find((el) => this.tracker.getTrackedEntry(el) !== undefined) ?? null;
    this.onMessagesRemoved?.({ chatId, chatSwitchEpoch: this.chatSwitchEpoch, removedMessages: removed });
  }
  private collectFocusMessages(diff: TrackerSyncResult, prepended: Set<Node>, listEl: Element): ChatMessage[] {
    const focus: ChatMessage[] = [];
    for (const item of diff.added) {
      const msg = item.extracted.message;
      if (msg.sourceMessageId !== undefined) {
        if (this.seenMessageIds.has(msg.sourceMessageId)) continue;
        this.seenMessageIds.add(msg.sourceMessageId);
      }
      const isHist = isDescendantOfAny(item.element, prepended, listEl) || this.isHistoricalInsertion(item.element, listEl, item.extracted.hasExplicitTimestamp, msg.timestampMs);
      if (isHist && this.lastKnownBottomEl !== null) continue;
      this.recordLiveElement(item.element, item.extracted.hasExplicitTimestamp, msg);
      if (!isHist) focus.push(msg);
    }
    for (const exp of diff.expanded) {
      if (exp.extracted.hasExplicitTimestamp) this.latestExplicitTsMs = Math.max(this.latestExplicitTsMs ?? -1, exp.extracted.message.timestampMs);
      this.windowBuffer.upsertMessage(exp.extracted.message);
      focus.push(exp.extracted.message);
    }
    return focus;
  }

  private handleMutations(mutations: readonly MutationRecord[]): void {
    if (this.syncActiveChat(false) || this.activeChat === null || this.activeChat.identityStatus !== "verified") return;
    const listEl = findMessageListElement(this.root, this.selectors);
    if (listEl === null) return;
    const listSwapped = this.attachScrollListener(listEl);
    const allElements = findMessageElements(listEl, this.selectors);
    if (listSwapped) { this.resetAndSeed(allElements, this.activeChat.chatId); return; }
    const chat = this.activeChat;
    const prepended = collectPrependedNodes(mutations, this.tracker.getSeenElements(), this.selectors);
    const unseen = allElements.filter((el) => !this.tracker.hasSeen(el));
    if (this.awaitingEmptyChatHydration && unseen.length > 1) { this.resetAndSeed(allElements, chat.chatId); return; }
    this.awaitingEmptyChatHydration = false;
    const allowHardDelete = !(prepended.size > 0 && this.nowMs() - this.lastScrollUpAtMs <= this.scrollSuppressMs);
    const diff = this.tracker.sync(allElements, chat.chatId, this.nowMs(), this.extractFn, allowHardDelete);
    if (diff.bulkReplacedAll) { this.resetAndSeed(allElements, chat.chatId); return; }
    if (diff.removed.length > 0) this.applyRemovals(diff.removed, allElements, chat.chatId);
    const focus = this.collectFocusMessages(diff, prepended, listEl);
    const latest = focus[focus.length - 1];
    if (latest === undefined) return;
    const windowMsgs = this.windowBuffer.getWindow(chat.chatId).messages;
    this.onNewMessageWindow({
      chatId: chat.chatId, label: chat.label, chatSwitchEpoch: this.chatSwitchEpoch, latestMessage: latest,
      messages: windowMsgs, focusMessages: focus, focusFromIndex: focus[0] ? findFocusStartIndex(windowMsgs, focus[0]) : Math.max(0, windowMsgs.length - 1)
    });
  }
}
