import { buildMessageFingerprint } from "../domain/event-id.js";
import type { ChatMessage } from "../domain/schemas.js";
import {
  estimateTokenCount, MAX_BUFFERED_HISTORY_MESSAGES, MAX_CONTEXT_CHARS, MAX_CONTEXT_MESSAGES, MAX_CONTEXT_TOKEN_BUDGET,
  selectAdaptiveContextMessages, type AdaptiveSelectionOptions, type RedactedMessageItem
} from "./adaptive-context.js";
import { redactSensitiveText, type RedactionCategory } from "./redactor.js";
import { normalizeWhitespace } from "./text-normalize.js";
import { removeMessagesFromList, upsertMessageInList, type WindowRemovalCriteria } from "./window-buffer-ops.js";

export { estimateTokenCount, MAX_BUFFERED_HISTORY_MESSAGES, MAX_CONTEXT_CHARS, MAX_CONTEXT_MESSAGES, MAX_CONTEXT_TOKEN_BUDGET, type AdaptiveSelectionOptions };

const MAX_TRACKED_CHATS = 100;

export class CrossChatMixingError extends Error {
  readonly code = "CROSS_CHAT_MIXING_FORBIDDEN";

  constructor(expectedChatId: string, actualChatId: string) {
    super(`Cross-chat mixing forbidden: expected ${expectedChatId}, received ${actualChatId}`);
    this.name = "CrossChatMixingError";
  }
}

export interface StableMessageIdentity {
  readonly fingerprint: string;
  readonly strategy: "stable_id" | "minute_bucket_fallback";
}

export interface ContextWindowResult {
  readonly chatId: string;
  readonly messages: readonly ChatMessage[];
  readonly combinedChars: number;
  readonly estimatedTokens: number;
  readonly truncated: boolean;
  readonly droppedNoiseCount: number;
  readonly selectedIndices: readonly number[];
  readonly mappedFocusFromIndex?: number;
  readonly redactionCount: number;
  readonly redactionCategories: readonly RedactionCategory[];
}

export function dedupeByStableIdKeepLatest(messages: readonly ChatMessage[]): ChatMessage[] {
  const seen = new Set<string>();
  const reversed: ChatMessage[] = [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg === undefined) continue;
    const stableId = msg.sourceMessageId?.trim();
    if (stableId !== undefined && stableId.length > 0) {
      if (seen.has(stableId)) continue;
      seen.add(stableId);
      reversed.push({ ...msg, sourceMessageId: stableId });
      continue;
    }
    const { sourceMessageId: _unused, ...withoutStableId } = msg;
    reversed.push(withoutStableId);
  }
  reversed.reverse();
  return reversed;
}

function validateChatMessages(chatId: string, rawMessages: readonly ChatMessage[]): ChatMessage[] {
  const valid: ChatMessage[] = [];
  for (const raw of rawMessages) {
    const actualChatId = raw.chatId.trim();
    if (actualChatId !== chatId) throw new CrossChatMixingError(chatId, actualChatId);
    if (!Number.isInteger(raw.timestampMs) || raw.timestampMs < 0) {
      throw new Error("Message timestampMs must be a non-negative integer");
    }
    if (normalizeWhitespace(raw.text).length > 0) valid.push(raw);
  }
  return valid;
}

function prepareRedactedHistory(
  chatId: string,
  rawMessages: readonly ChatMessage[]
): { readonly items: readonly RedactedMessageItem[]; readonly historyTrimmed: boolean; readonly droppedLead: number } {
  const deduped = dedupeByStableIdKeepLatest(validateChatMessages(chatId, rawMessages));
  const historyTrimmed = deduped.length > MAX_BUFFERED_HISTORY_MESSAGES;
  const droppedLead = historyTrimmed ? deduped.length - MAX_BUFFERED_HISTORY_MESSAGES : 0;
  const candidateHistory = historyTrimmed ? deduped.slice(-MAX_BUFFERED_HISTORY_MESSAGES) : deduped;

  // Mandatory redaction runs unconditionally BEFORE any adaptive selection or 1,500-char slicing.
  const items: RedactedMessageItem[] = candidateHistory.map((raw) => {
    const res = redactSensitiveText(normalizeWhitespace(raw.text));
    const message: ChatMessage = { ...(raw.sourceMessageId !== undefined ? { sourceMessageId: raw.sourceMessageId } : {}), chatId, text: res.redactedText, timestampMs: raw.timestampMs };
    return { message, redactionCount: res.redactionCount, categories: res.categories };
  });
  return { items, historyTrimmed, droppedLead };
}

export function buildSingleChatContextWindow(
  targetChatId: string, rawMessages: readonly ChatMessage[], options?: AdaptiveSelectionOptions
): ContextWindowResult {
  const chatId = targetChatId.trim();
  if (chatId.length === 0) throw new Error("targetChatId must be non-empty");
  const { items, historyTrimmed, droppedLead } = prepareRedactedHistory(chatId, rawMessages);
  const adjFocus = options?.focusFromIndex !== undefined ? Math.max(0, options.focusFromIndex - droppedLead) : undefined;
  const sel = selectAdaptiveContextMessages(items, { ...options, ...(adjFocus !== undefined ? { focusFromIndex: adjFocus } : {}) });
  return {
    chatId, messages: sel.messages, combinedChars: sel.combinedChars, estimatedTokens: sel.estimatedTokens,
    truncated: historyTrimmed || sel.truncated, droppedNoiseCount: sel.droppedNoiseCount, selectedIndices: sel.selectedIndices,
    ...(sel.mappedFocusFromIndex !== undefined ? { mappedFocusFromIndex: sel.mappedFocusFromIndex } : {}),
    redactionCount: sel.redactionCount, redactionCategories: sel.redactionCategories
  };
}

export async function buildStableMessageIdentity(message: ChatMessage): Promise<StableMessageIdentity> {
  const stableId = message.sourceMessageId?.trim();
  const hasStable = stableId !== undefined && stableId.length > 0;
  const fingerprint = await buildMessageFingerprint({
    chatId: message.chatId,
    ...(hasStable ? { sourceMessageId: stableId } : {}),
    text: message.text,
    timestampMs: message.timestampMs
  });
  return { fingerprint, strategy: hasStable ? "stable_id" : "minute_bucket_fallback" };
}

export class SingleChatWindowBuffer {
  private readonly buckets = new Map<string, ChatMessage[]>();

  push(message: ChatMessage): ContextWindowResult {
    return this.commitMessages(message.chatId, [...(this.buckets.get(message.chatId.trim()) ?? []), message]);
  }

  upsertMessage(message: ChatMessage): ContextWindowResult {
    const chatId = message.chatId.trim();
    if (chatId.length === 0) throw new Error("message.chatId must be non-empty");
    const updated = upsertMessageInList(this.buckets.get(chatId) ?? [], message);
    return this.commitMessages(chatId, updated);
  }

  removeMessages(chatId: string, criteria: WindowRemovalCriteria): number {
    const cleanId = chatId.trim();
    const existing = this.buckets.get(cleanId);
    if (existing === undefined || existing.length === 0) return 0;
    const { remaining, removedCount } = removeMessagesFromList(existing, criteria);
    if (removedCount === 0) return 0;
    if (remaining.length === 0) this.buckets.delete(cleanId);
    else this.buckets.set(cleanId, remaining);
    return removedCount;
  }

  getWindow(chatId: string, options?: AdaptiveSelectionOptions): ContextWindowResult {
    const cleanId = chatId.trim();
    return buildSingleChatContextWindow(cleanId, this.buckets.get(cleanId) ?? [], options);
  }

  clearChat(chatId: string): void { this.buckets.delete(chatId.trim()); }
  clearAll(): void { this.buckets.clear(); }

  private commitMessages(rawChatId: string, messages: readonly ChatMessage[]): ContextWindowResult {
    const chatId = rawChatId.trim();
    if (chatId.length === 0) throw new Error("message.chatId must be non-empty");
    const { items, historyTrimmed } = prepareRedactedHistory(chatId, messages);
    const sel = selectAdaptiveContextMessages(items);
    if (items.length > 0) {
      this.buckets.delete(chatId);
      this.buckets.set(chatId, items.map((it) => it.message));
      while (this.buckets.size > MAX_TRACKED_CHATS) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey === undefined) break;
        this.buckets.delete(oldestKey);
      }
    }
    return {
      chatId, messages: sel.messages, combinedChars: sel.combinedChars, estimatedTokens: sel.estimatedTokens,
      truncated: historyTrimmed || sel.truncated, droppedNoiseCount: sel.droppedNoiseCount,
      selectedIndices: sel.selectedIndices, redactionCount: sel.redactionCount, redactionCategories: sel.redactionCategories
    };
  }
}
