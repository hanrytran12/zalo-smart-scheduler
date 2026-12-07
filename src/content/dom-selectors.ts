import type { ChatMessage } from "../domain/schemas.js";
import { MAX_CONTEXT_CHARS } from "../prefilter/context-window.js";
import { redactSensitiveText } from "../prefilter/redactor.js";
import { isRecalledMessageText, normalizeWhitespace, safeSliceUtf16 } from "../prefilter/text-normalize.js";
import {
  CHAT_IDENTITY_OBSERVED_ATTRIBUTES, resolveActiveChatDescriptor, type ActiveChatDescriptor
} from "./conversation-resolver.js";

export { CHAT_IDENTITY_OBSERVED_ATTRIBUTES, type ActiveChatDescriptor };

export interface ZaloDomSelectors {
  readonly chatRootSelectors: readonly string[];
  readonly chatTitleSelectors: readonly string[];
  readonly chatHeaderSelectors?: readonly string[];
  readonly chatIdAttributes?: readonly string[];
  readonly activeConversationItemSelectors?: readonly string[];
  readonly conversationItemTitleSelectors?: readonly string[];
  readonly messageListSelectors: readonly string[];
  readonly messageItemSelectors: readonly string[];
  readonly messageTextSelectors: readonly string[];
  readonly messageIdAttributes: readonly string[];
  readonly messageTimestampAttributes: readonly string[];
}

export const DEFAULT_ZALO_SELECTORS: ZaloDomSelectors = {
  chatRootSelectors: ["[data-chat-id]", "[data-conversation-id]", "[data-thread-id]", "[data-peer-id]", "[data-group-id]", "#chatViewContainer", ".chat-view"],
  chatTitleSelectors: ["[data-testid='chat-header-title']", ".header-title", "header .title"],
  chatHeaderSelectors: ["[data-testid='chat-header']", "#header", ".chat-header"],
  chatIdAttributes: ["data-chat-id", "data-conversation-id", "data-thread-id", "data-peer-id", "data-group-id", "data-conv-id"],
  activeConversationItemSelectors: [
    "[data-testid='conversation-item'][aria-selected='true']", "[data-testid='conversation-item'].selected",
    ".conv-item.selected", "[role='listitem'][aria-selected='true']", "[role='option'][aria-selected='true']"
  ],
  conversationItemTitleSelectors: ["[data-testid='conv-title']", ".conv-item-title", ".conv-title", ".conv-item-title__name", ".truncate"],
  messageListSelectors: ["[data-testid='message-list']", "#messageViewScroll", ".message-view__scroll"],
  messageItemSelectors: ["[data-component='message-content-view']", "[data-msg-id]", "[data-message-id]", "[data-id]", ".msg-item", ".chat-message"],
  messageTextSelectors: ["[data-component='message-text-content']", "[data-testid='message-text']", ".message-text", ".text"],
  messageIdAttributes: ["data-qid", "data-msg-id", "data-message-id", "data-id", "id"],
  messageTimestampAttributes: ["data-timestamp", "data-ts", "data-time"]
};

export interface ExtractedDomMessage {
  readonly message: ChatMessage;
  readonly hasExplicitTimestamp: boolean;
}

function queryFirst(root: ParentNode, selectors: readonly string[]): Element | null {
  for (const selector of selectors) {
    const found = root.querySelector(selector);
    if (found !== null) return found;
  }
  return null;
}

export function extractActiveChatDescriptor(
  root: ParentNode,
  selectors: ZaloDomSelectors = DEFAULT_ZALO_SELECTORS,
  pageUrl?: string
): ActiveChatDescriptor | null {
  return resolveActiveChatDescriptor(root, selectors, pageUrl);
}

export function findMessageListElement(root: ParentNode, selectors: ZaloDomSelectors = DEFAULT_ZALO_SELECTORS): Element | null {
  return queryFirst(root, selectors.messageListSelectors);
}

export function findMessageElements(container: ParentNode, selectors: ZaloDomSelectors = DEFAULT_ZALO_SELECTORS): Element[] {
  const picked = new Set<Element>();
  const priorSelectors: string[] = [];
  for (const selector of selectors.messageItemSelectors) {
    if (selector.trim().length === 0) continue;
    const higherJoined = priorSelectors.join(", ");
    for (const el of Array.from(container.querySelectorAll(selector))) {
      let hasAncestor = picked.has(el);
      for (let p = el.parentElement; !hasAncestor && p !== null; p = p.parentElement) {
        if (picked.has(p)) hasAncestor = true;
      }
      if (!hasAncestor && (higherJoined.length === 0 || el.querySelector(higherJoined) === null)) picked.add(el);
    }
    priorSelectors.push(selector);
  }
  return Array.from(picked).sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : b.compareDocumentPosition(a) & 4 ? 1 : 0));
}

function parseTimestampMs(raw: string | null): number | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!/^\d{1,16}$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return null;
  return parsed >= 1_000_000_000 && parsed < 1_000_000_000_000 ? parsed * 1000 : parsed;
}

export function extractMessageFromElement(
  el: Element,
  chatId: string,
  fallbackNowMs: number,
  selectors: ZaloDomSelectors = DEFAULT_ZALO_SELECTORS
): ExtractedDomMessage | null {
  const textEl = queryFirst(el, selectors.messageTextSelectors);
  const rawText = normalizeWhitespace((textEl ?? el).textContent ?? "");
  if (rawText.length === 0) return null;
  // Mandatory redaction BEFORE UTF-16-safe 1,500-char slicing so boundary secrets never leak partially.
  const redactedText = redactSensitiveText(rawText).redactedText;
  const boundedText = safeSliceUtf16(redactedText, MAX_CONTEXT_CHARS).trim();
  if (boundedText.length === 0) return null;

  let sourceMessageId: string | undefined;
  for (const attr of selectors.messageIdAttributes) {
    const val = el.getAttribute(attr)?.trim() ?? "";
    if (val.length > 0 && val.length <= 128) {
      sourceMessageId = val;
      break;
    }
  }
  let explicitTs: number | null = null;
  for (const attr of selectors.messageTimestampAttributes) {
    explicitTs = parseTimestampMs(el.getAttribute(attr));
    if (explicitTs !== null) break;
  }
  return {
    message: {
      ...(sourceMessageId !== undefined ? { sourceMessageId } : {}),
      chatId,
      text: boundedText,
      timestampMs: explicitTs ?? Math.max(0, Math.floor(fallbackNowMs))
    },
    hasExplicitTimestamp: explicitTs !== null
  };
}

export function isDescendantOfAny(node: Node, roots: ReadonlySet<Node>, stopAt: Node): boolean {
  let cur: Node | null = node;
  while (cur !== null && cur !== stopAt) {
    if (roots.has(cur)) return true;
    cur = cur.parentNode;
  }
  return false;
}

export function hasSeenMessageAtOrAfter(
  startSibling: Node | null,
  seenElements: WeakSet<Element>,
  selectors: ZaloDomSelectors
): boolean {
  let cur: Node | null = startSibling;
  while (cur !== null) {
    if (cur.nodeType === 1) {
      const el = cur as Element;
      if (seenElements.has(el)) return true;
      for (const child of findMessageElements(el, selectors)) {
        if (seenElements.has(child)) return true;
      }
    }
    cur = cur.nextSibling;
  }
  return false;
}

export function collectPrependedNodes(
  mutations: readonly MutationRecord[],
  seenElements: WeakSet<Element>,
  selectors: ZaloDomSelectors
): Set<Node> {
  const prepended = new Set<Node>();
  for (const m of mutations) {
    if (m.type === "childList" && hasSeenMessageAtOrAfter(m.nextSibling, seenElements, selectors)) {
      for (const n of Array.from(m.addedNodes)) prepended.add(n);
    }
  }
  return prepended;
}

export function isNearListBottom(listEl: Element, proximityPx = 80): boolean {
  const scrollable = listEl.scrollHeight - listEl.clientHeight;
  return scrollable <= proximityPx || listEl.scrollTop >= scrollable - proximityPx;
}

function hasOverflowScrollCss(el: Element): boolean {
  if (/(?:^|;)\s*overflow(?:-[xy])?\s*:\s*(?:auto|scroll)\b/i.test(el.getAttribute("style") ?? "")) return true;
  const ov = el.ownerDocument?.defaultView?.getComputedStyle?.(el)?.overflowY;
  return ov === "auto" || ov === "scroll";
}

export function findScrollContainerElement(listEl: Element): Element {
  const candidates: Element[] = [listEl];
  for (let d = 0, cur = listEl.parentElement; d < 3 && cur !== null && cur.tagName !== "BODY" && cur.tagName !== "HTML"; d += 1, cur = cur.parentElement) candidates.push(cur);
  return candidates.find(hasOverflowScrollCss) ?? candidates.find((el) => el.scrollHeight > el.clientHeight) ?? listEl;
}

export function isRecalledMessageElement(el: Element): boolean {
  if (el.matches("[data-testid='recalled-message'], .msg-recalled, .recall-msg")) return true;
  if (el.querySelector("[data-testid='recalled-message'], .msg-recalled, .recall-msg") !== null) return true;
  return isRecalledMessageText(el.textContent ?? "");
}
