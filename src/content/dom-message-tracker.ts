import type { ConversationIdentityStatus } from "../domain/conversation-identity.js";
import type { ChatMessage } from "../domain/schemas.js";
import { compareExpandCollapseText, isRecalledMessageText } from "../prefilter/text-normalize.js";
import { isRecalledMessageElement, type ExtractedDomMessage, type ZaloDomSelectors } from "./dom-selectors.js";

export type ExtractDomMessageFn = (el: Element, chatId: string, nowMs: number) => ExtractedDomMessage | null;

export interface ChatSwitchEvent {
  readonly previousChatId: string | null;
  readonly nextChatId: string | null;
  readonly nextIdentityStatus?: ConversationIdentityStatus | null;
  readonly label: string | null;
  readonly chatSwitchEpoch: number;
}
export interface NewMessageWindowEvent {
  readonly chatId: string;
  readonly label: string;
  readonly chatSwitchEpoch: number;
  readonly latestMessage: ChatMessage;
  readonly messages: readonly ChatMessage[];
  readonly focusMessages?: readonly ChatMessage[];
  readonly focusFromIndex?: number;
}
export interface MessagesRemovedEvent {
  readonly chatId: string;
  readonly chatSwitchEpoch: number;
  readonly removedMessages: readonly ChatMessage[];
}
export interface ZaloDomAdapterOptions {
  readonly root: Document | Element;
  readonly selectors?: ZaloDomSelectors;
  readonly nowMs?: () => number;
  readonly scrollSuppressMs?: number;
  readonly onNewMessageWindow: (event: NewMessageWindowEvent) => void;
  readonly onMessagesRemoved?: (event: MessagesRemovedEvent) => void;
  readonly onChatChanged?: (event: ChatSwitchEvent) => void;
}

export interface TrackedDomEntry {
  element: Element;
  message: ChatMessage;
  hasExplicitTimestamp: boolean;
}

export interface TrackerSyncResult {
  readonly bulkReplacedAll: boolean;
  readonly added: readonly { readonly element: Element; readonly extracted: ExtractedDomMessage }[];
  readonly expanded: readonly { readonly element: Element; readonly extracted: ExtractedDomMessage; readonly previous: ChatMessage }[];
  readonly removed: readonly ChatMessage[];
}

export class DomMessageTracker {
  private seenElements = new WeakSet<Element>();
  private readonly trackedByEl = new Map<Element, TrackedDomEntry>();
  private readonly trackedById = new Map<string, TrackedDomEntry>();

  getSeenElements(): WeakSet<Element> { return this.seenElements; }
  hasSeen(el: Element): boolean { return this.seenElements.has(el); }
  getTrackedEntry(el: Element): TrackedDomEntry | undefined { return this.trackedByEl.get(el); }
  getTrackedCount(): number { return this.trackedByEl.size; }

  reset(elements: readonly Element[], chatId: string, nowMs: number, extract: ExtractDomMessageFn): void {
    this.seenElements = new WeakSet<Element>();
    this.trackedByEl.clear();
    this.trackedById.clear();
    for (const el of elements) {
      if (isRecalledMessageElement(el)) { this.seenElements.add(el); continue; }
      const res = extract(el, chatId, nowMs);
      if (res === null) continue;
      this.seenElements.add(el);
      if (!isRecalledMessageText(res.message.text)) this.setTrackedEntry(el, res);
    }
  }

  sync(
    allElements: readonly Element[],
    chatId: string,
    nowMs: number,
    extract: ExtractDomMessageFn,
    allowHardDelete: boolean
  ): TrackerSyncResult {
    const allSet = new Set(allElements);
    const unseen = allElements.filter((el) => !this.seenElements.has(el));
    if (this.isBulkListReplacement(allSet, unseen, chatId, nowMs, extract)) {
      return { bulkReplacedAll: true, added: [], expanded: [], removed: [] };
    }
    const added: Array<{ element: Element; extracted: ExtractedDomMessage }> = [];
    const expanded: Array<{ element: Element; extracted: ExtractedDomMessage; previous: ChatMessage }> = [];
    const removed: ChatMessage[] = [];
    const reboundIds = new Set<string>();

    for (const el of allElements) {
      const existing = this.trackedByEl.get(el);
      if (existing !== undefined) {
        this.reconcileExisting(el, existing, chatId, nowMs, extract, expanded, removed);
        continue;
      }
      if (this.seenElements.has(el)) continue;
      if (isRecalledMessageElement(el)) { this.seenElements.add(el); continue; }
      const res = extract(el, chatId, nowMs);
      if (res === null) continue;
      this.seenElements.add(el);
      const sid = res.message.sourceMessageId?.trim();
      if (isRecalledMessageText(res.message.text)) {
        const prev = sid ? this.trackedById.get(sid) : undefined;
        if (prev !== undefined) { this.deleteEntry(prev); removed.push(prev.message); }
        continue;
      }
      const byId = sid ? this.trackedById.get(sid) : undefined;
      if (byId !== undefined) {
        this.rebindEntry(el, byId, res, expanded);
        if (sid) reboundIds.add(sid);
        continue;
      }
      this.setTrackedEntry(el, res);
      added.push({ element: el, extracted: res });
    }

    if (allowHardDelete) {
      for (const [el, entry] of Array.from(this.trackedByEl.entries())) {
        const sid = entry.message.sourceMessageId?.trim();
        if (allSet.has(el) || (sid !== undefined && reboundIds.has(sid))) continue;
        this.deleteEntry(entry);
        removed.push(entry.message);
      }
    }
    return { bulkReplacedAll: false, added, expanded, removed };
  }

  private isBulkListReplacement(allSet: ReadonlySet<Element>, unseen: readonly Element[], chatId: string, nowMs: number, extract: ExtractDomMessageFn): boolean {
    if (this.trackedByEl.size === 0 || unseen.length <= 1) return false;
    for (const el of this.trackedByEl.keys()) { if (allSet.has(el)) return false; }
    let liveUnseen = 0;
    for (const el of unseen) { if (!isRecalledMessageElement(el) && extract(el, chatId, nowMs) !== null) liveUnseen += 1; }
    return liveUnseen > 1;
  }

  private reconcileExisting(el: Element, entry: TrackedDomEntry, chatId: string, nowMs: number, extract: ExtractDomMessageFn, expanded: Array<{ element: Element; extracted: ExtractedDomMessage; previous: ChatMessage }>, removed: ChatMessage[]): void {
    const res = isRecalledMessageElement(el) ? null : extract(el, chatId, nowMs);
    if (res === null && !isRecalledMessageElement(el)) return;
    if (res === null || isRecalledMessageText(res.message.text)) { this.deleteEntry(entry); removed.push(entry.message); return; }
    this.applyExpansionIfNeeded(el, entry, res, expanded);
  }

  private rebindEntry(el: Element, entry: TrackedDomEntry, res: ExtractedDomMessage, expanded: Array<{ element: Element; extracted: ExtractedDomMessage; previous: ChatMessage }>): void {
    this.trackedByEl.delete(entry.element);
    entry.element = el;
    this.trackedByEl.set(el, entry);
    this.applyExpansionIfNeeded(el, entry, res, expanded);
  }

  private applyExpansionIfNeeded(el: Element, entry: TrackedDomEntry, res: ExtractedDomMessage, expanded: Array<{ element: Element; extracted: ExtractedDomMessage; previous: ChatMessage }>): void {
    if (compareExpandCollapseText(entry.message.text, res.message.text) !== "expanded") return;
    const previous = entry.message;
    entry.message = res.message;
    entry.hasExplicitTimestamp = res.hasExplicitTimestamp;
    expanded.push({ element: el, extracted: res, previous });
  }

  private setTrackedEntry(el: Element, res: ExtractedDomMessage): void {
    const entry: TrackedDomEntry = { element: el, message: res.message, hasExplicitTimestamp: res.hasExplicitTimestamp };
    this.trackedByEl.set(el, entry);
    const sid = res.message.sourceMessageId?.trim();
    if (sid !== undefined && sid.length > 0) this.trackedById.set(sid, entry);
  }

  private deleteEntry(entry: TrackedDomEntry): void {
    this.trackedByEl.delete(entry.element);
    const sid = entry.message.sourceMessageId?.trim();
    if (sid !== undefined && sid.length > 0 && this.trackedById.get(sid) === entry) this.trackedById.delete(sid);
  }
}

export function findFocusStartIndex(windowMsgs: readonly ChatMessage[], firstFocus: ChatMessage): number {
  const sid = firstFocus.sourceMessageId?.trim();
  if (sid !== undefined && sid.length > 0) {
    const idx = windowMsgs.findIndex((m) => m.sourceMessageId?.trim() === sid);
    if (idx !== -1) return idx;
  }
  const idx = windowMsgs.findIndex((m) => m.text === firstFocus.text && m.timestampMs === firstFocus.timestampMs);
  return idx !== -1 ? idx : Math.max(0, windowMsgs.length - 1);
}
