import {
  isLegacyUnreliableChatId, isTrustworthyConversationId,
  type ConversationIdentitySource, type UnresolvedIdentityReason
} from "../domain/conversation-identity.js";
import { normalizeWhitespace, safeSliceUtf16 } from "../prefilter/text-normalize.js";

export interface ConversationResolverSelectors {
  readonly chatRootSelectors: readonly string[];
  readonly chatTitleSelectors: readonly string[];
  readonly messageListSelectors: readonly string[];
  readonly chatHeaderSelectors?: readonly string[];
  readonly chatIdAttributes?: readonly string[];
  readonly activeConversationItemSelectors?: readonly string[];
  readonly conversationItemTitleSelectors?: readonly string[];
}

export type ActiveChatDescriptor =
  | { readonly identityStatus: "verified"; readonly chatId: string; readonly label: string; readonly source: Exclude<ConversationIdentitySource, "none"> }
  | { readonly identityStatus: "unresolved"; readonly chatId: null; readonly label: string; readonly source: "none"; readonly unresolvedReason: UnresolvedIdentityReason };

export const CHAT_IDENTITY_OBSERVED_ATTRIBUTES = [
  "data-chat-id", "data-conversation-id", "data-thread-id", "data-peer-id",
  "data-group-id", "data-conv-id", "data-id", "data-ava-uid", "aria-selected", "class"
] as const;

const DEFAULT_HEADER_SELECTORS = ["[data-testid='chat-header']", "#header", ".chat-header"];
const DEFAULT_ID_ATTRS = ["data-chat-id", "data-conversation-id", "data-thread-id", "data-peer-id", "data-group-id", "data-conv-id"];
const DEFAULT_ACTIVE_ITEM_SELECTORS = [
  "[data-testid='conversation-item'][aria-selected='true']", "[data-testid='conversation-item'].selected",
  ".conv-item.selected", "[role='listitem'][aria-selected='true']", "[role='option'][aria-selected='true']"
];
const DEFAULT_ITEM_TITLE_SELECTORS = ["[data-testid='conv-title']", ".conv-item-title", ".conv-title", ".conv-item-title__name", ".truncate"];
const SIDEBAR_ITEM_SELECTOR = "[data-testid='conversation-item'], .conv-item, [role='listitem'], [role='option']";
const ZALO_STATIC_UI_DATA_ID_RE = /^(?:div|btn|txt|ico|tab|lbl)_[A-Za-z0-9_]+$/;
const AVATAR_UID_RE = /^[A-Za-z0-9_-]{6,64}$/;
const URL_CONV_ID_RE = /^[A-Za-z0-9_-]{3,120}$/;
const URL_HASH_CONV_RE = /^#\/(?:chat|conversation|c)\/([A-Za-z0-9_-]{3,120})(?:[/?#]|$)/;

function queryFirstNonSidebar(root: ParentNode, selectors: readonly string[]): Element | null {
  for (const selector of selectors) {
    for (const el of Array.from(root.querySelectorAll(selector))) {
      if (!el.matches(SIDEBAR_ITEM_SELECTOR)) return el;
    }
  }
  return null;
}

function queryFirst(root: ParentNode, selectors: readonly string[]): Element | null {
  for (const selector of selectors) {
    const found = root.querySelector(selector);
    if (found !== null) return found;
  }
  return null;
}

function extractAttrIdentity(el: Element | null, attrs: readonly string[]): { readonly id: string | null; readonly sawLegacy: boolean } {
  if (el === null) return { id: null, sawLegacy: false };
  let sawLegacy = false;
  for (const attr of attrs) {
    const raw = el.getAttribute(attr)?.trim() ?? "";
    if (raw.length === 0 || ZALO_STATIC_UI_DATA_ID_RE.test(raw)) continue;
    if (isLegacyUnreliableChatId(raw)) { sawLegacy = true; continue; }
    if (isTrustworthyConversationId(raw)) return { id: raw, sawLegacy };
  }
  return { id: null, sawLegacy };
}

function extractSingleAvatarUid(item: Element): string | null {
  if (item.querySelector(".zavatar-multi") !== null) return null;
  const avaEls = Array.from(item.querySelectorAll("[data-ava-uid]"));
  if (avaEls.length !== 1) return null;
  const raw = avaEls[0]!.getAttribute("data-ava-uid")?.trim() ?? "";
  if (!AVATAR_UID_RE.test(raw) || isLegacyUnreliableChatId(raw) || ZALO_STATIC_UI_DATA_ID_RE.test(raw)) return null;
  return `zalo_ava_${raw}`;
}

function resolveSidebarIdentity(
  root: ParentNode,
  rawLabel: string,
  activeItemSelectors: readonly string[],
  itemTitleSelectors: readonly string[],
  idAttrs: readonly string[]
): { readonly status: "verified"; readonly chatId: string } | { readonly status: "ambiguous" } | { readonly status: "none"; readonly sawLegacy: boolean } {
  const uniqueItems = new Set<Element>();
  for (const selector of activeItemSelectors) {
    for (const el of Array.from(root.querySelectorAll(selector))) uniqueItems.add(el);
  }
  if (uniqueItems.size === 0) return { status: "none", sawLegacy: false };

  const sidebarAttrs = [...idAttrs, "data-id"];
  const foundIds = new Set<string>();
  let sawLegacy = false;
  let itemsWithId = 0;
  let matchedItem: Element | null = null;
  for (const item of uniqueItems) {
    const hit = extractAttrIdentity(item, sidebarAttrs);
    if (hit.sawLegacy) sawLegacy = true;
    const resolvedId = hit.id ?? extractSingleAvatarUid(item);
    if (resolvedId !== null) { foundIds.add(resolvedId); itemsWithId += 1; matchedItem = item; }
  }
  if (uniqueItems.size > 1 && (foundIds.size !== 1 || itemsWithId !== uniqueItems.size)) return { status: "ambiguous" };
  if (foundIds.size !== 1 || matchedItem === null) return uniqueItems.size > 1 ? { status: "ambiguous" } : { status: "none", sawLegacy };

  const sidebarId = Array.from(foundIds)[0]!;
  const itemTitle = normalizeWhitespace(queryFirst(matchedItem, itemTitleSelectors)?.textContent ?? "").toLowerCase();
  if (rawLabel.length > 0 && itemTitle.length > 0 && itemTitle !== rawLabel.toLowerCase()) return { status: "ambiguous" };
  return { status: "verified", chatId: sidebarId };
}

function resolveUrlConversationId(root: ParentNode, pageUrl?: string): { readonly id: string | null; readonly sawLegacy: boolean } {
  const doc = root.nodeType === 9 ? (root as Document) : root.ownerDocument;
  const href = pageUrl ?? doc?.defaultView?.location?.href;
  if (typeof href !== "string" || href.length === 0) return { id: null, sawLegacy: false };
  let url: URL;
  try { url = new URL(href); } catch { return { id: null, sawLegacy: false }; }
  if (url.origin !== "https://chat.zalo.me") return { id: null, sawLegacy: false };

  let candidate: string | null = null;
  for (const key of ["convId", "chatId", "uid", "gid"]) {
    const val = url.searchParams.get(key)?.trim() ?? "";
    if (val.length > 0) { candidate = val; break; }
  }
  if (candidate === null) candidate = URL_HASH_CONV_RE.exec(url.hash)?.[1] ?? null;
  if (candidate === null) return { id: null, sawLegacy: false };
  if (isLegacyUnreliableChatId(candidate)) return { id: null, sawLegacy: true };
  return URL_CONV_ID_RE.test(candidate) ? { id: `zalo_url_${candidate}`, sawLegacy: false } : { id: null, sawLegacy: false };
}

export function resolveActiveChatDescriptor(
  root: ParentNode,
  selectors: ConversationResolverSelectors,
  pageUrl?: string
): ActiveChatDescriptor | null {
  const idAttrs = selectors.chatIdAttributes ?? DEFAULT_ID_ATTRS;
  const headerSelectors = selectors.chatHeaderSelectors ?? DEFAULT_HEADER_SELECTORS;
  const activeItemSelectors = selectors.activeConversationItemSelectors ?? DEFAULT_ACTIVE_ITEM_SELECTORS;
  const itemTitleSelectors = selectors.conversationItemTitleSelectors ?? DEFAULT_ITEM_TITLE_SELECTORS;

  const chatRoot = queryFirstNonSidebar(root, selectors.chatRootSelectors);
  const titleEl = queryFirst(chatRoot ?? root, selectors.chatTitleSelectors) ?? queryFirst(root, selectors.chatTitleSelectors);
  const rawLabel = normalizeWhitespace(titleEl?.textContent ?? "");
  const label = safeSliceUtf16(rawLabel.length > 0 ? rawLabel : "Zalo Chat", 120);
  const chatHeader = queryFirst(chatRoot ?? root, headerSelectors) ?? queryFirst(root, headerSelectors);

  const rootHit = extractAttrIdentity(chatRoot, idAttrs);
  const headerHit = extractAttrIdentity(chatHeader, idAttrs);
  const titleAncestor = titleEl?.closest(idAttrs.map((a) => `[${a}]`).join(", ")) ?? null;
  const ancestorHit = titleAncestor !== null && !titleAncestor.matches(SIDEBAR_ITEM_SELECTOR)
    ? extractAttrIdentity(titleAncestor, idAttrs)
    : { id: null, sawLegacy: false };

  if (rootHit.id !== null && headerHit.id !== null && rootHit.id !== headerHit.id) {
    return { identityStatus: "unresolved", chatId: null, label, source: "none", unresolvedReason: "AMBIGUOUS_ACTIVE_ITEM" };
  }
  if (rootHit.id !== null) return { identityStatus: "verified", chatId: rootHit.id, label, source: "dom_chat_root_attr" };
  const domHeaderId = headerHit.id ?? ancestorHit.id;
  if (domHeaderId !== null) return { identityStatus: "verified", chatId: domHeaderId, label, source: "dom_header_attr" };

  let sawLegacy = rootHit.sawLegacy || headerHit.sawLegacy || ancestorHit.sawLegacy;
  const sidebarRes = resolveSidebarIdentity(root, rawLabel, activeItemSelectors, itemTitleSelectors, idAttrs);
  if (sidebarRes.status === "ambiguous") {
    return { identityStatus: "unresolved", chatId: null, label, source: "none", unresolvedReason: "AMBIGUOUS_ACTIVE_ITEM" };
  }
  if (sidebarRes.status === "verified") {
    return { identityStatus: "verified", chatId: sidebarRes.chatId, label, source: "dom_active_conv_item_attr" };
  }
  if (sidebarRes.sawLegacy) sawLegacy = true;

  const urlRes = resolveUrlConversationId(root, pageUrl);
  if (urlRes.sawLegacy) sawLegacy = true;
  if (urlRes.id !== null) return { identityStatus: "verified", chatId: urlRes.id, label, source: "url_conversation_id" };

  const hasChatView = chatRoot !== null || queryFirst(root, selectors.messageListSelectors) !== null || rawLabel.length > 0;
  if (!hasChatView) return null;
  return {
    identityStatus: "unresolved", chatId: null, label, source: "none",
    unresolvedReason: sawLegacy ? "UNRELIABLE_LEGACY_ID" : "MISSING_STABLE_ID"
  };
}
