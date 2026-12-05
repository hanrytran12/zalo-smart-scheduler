import { buildMessageFingerprint } from "../domain/event-id.js";
import type { ChatMessage } from "../domain/schemas.js";
import { redactSensitiveText, type RedactionCategory } from "./redactor.js";
import { normalizeWhitespace, safeSliceUtf16 } from "./text-normalize.js";
import { removeMessagesFromList, upsertMessageInList, type WindowRemovalCriteria } from "./window-buffer-ops.js";

export const MAX_CONTEXT_MESSAGES = 5;
export const MAX_CONTEXT_CHARS = 1500;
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
  readonly truncated: boolean;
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

export function buildSingleChatContextWindow(
  targetChatId: string,
  rawMessages: readonly ChatMessage[]
): ContextWindowResult {
  const chatId = targetChatId.trim();
  if (chatId.length === 0) {
    throw new Error("targetChatId must be non-empty");
  }

  const deduped = dedupeByStableIdKeepLatest(validateChatMessages(chatId, rawMessages));
  const tailTruncated = deduped.length > MAX_CONTEXT_MESSAGES;
  const candidateTail = tailTruncated ? deduped.slice(-MAX_CONTEXT_MESSAGES) : deduped;

  // Mandatory redaction runs unconditionally BEFORE any 1,500-char UTF-16-safe slicing.
  const redactedItems = candidateTail.map((raw) => {
    const res = redactSensitiveText(normalizeWhitespace(raw.text));
    const message: ChatMessage = {
      ...(raw.sourceMessageId !== undefined ? { sourceMessageId: raw.sourceMessageId } : {}),
      chatId,
      text: res.redactedText,
      timestampMs: raw.timestampMs
    };
    return { message, redactionCount: res.redactionCount, categories: res.categories };
  });

  const selectedReverse: ChatMessage[] = [];
  const categories = new Set<RedactionCategory>();
  let redactionCount = 0;
  let combinedChars = 0;
  let truncated = tailTruncated;

  for (let i = redactedItems.length - 1; i >= 0; i -= 1) {
    const item = redactedItems[i];
    if (item === undefined) continue;
    const candidate = item.message;
    if (selectedReverse.length === 0 && candidate.text.length > MAX_CONTEXT_CHARS) {
      const sliced = safeSliceUtf16(candidate.text, MAX_CONTEXT_CHARS).trim();
      selectedReverse.push({ ...candidate, text: sliced });
      combinedChars = sliced.length;
      redactionCount += item.redactionCount;
      item.categories.forEach((cat) => categories.add(cat));
      truncated = true;
      break;
    }
    if (combinedChars + candidate.text.length > MAX_CONTEXT_CHARS) {
      truncated = true;
      break;
    }
    selectedReverse.push(candidate);
    combinedChars += candidate.text.length;
    redactionCount += item.redactionCount;
    item.categories.forEach((cat) => categories.add(cat));
  }

  selectedReverse.reverse();
  return {
    chatId,
    messages: selectedReverse,
    combinedChars,
    truncated,
    redactionCount,
    redactionCategories: [...categories]
  };
}

export async function buildStableMessageIdentity(
  message: ChatMessage
): Promise<StableMessageIdentity> {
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

  getWindow(chatId: string): ContextWindowResult {
    const cleanId = chatId.trim();
    return buildSingleChatContextWindow(cleanId, this.buckets.get(cleanId) ?? []);
  }

  clearChat(chatId: string): void {
    this.buckets.delete(chatId.trim());
  }

  clearAll(): void {
    this.buckets.clear();
  }

  private commitMessages(rawChatId: string, messages: readonly ChatMessage[]): ContextWindowResult {
    const chatId = rawChatId.trim();
    if (chatId.length === 0) throw new Error("message.chatId must be non-empty");
    const window = buildSingleChatContextWindow(chatId, messages);
    if (window.messages.length === 0) return window;
    this.buckets.delete(chatId);
    this.buckets.set(chatId, [...window.messages]);
    while (this.buckets.size > MAX_TRACKED_CHATS) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
    return window;
  }
}
