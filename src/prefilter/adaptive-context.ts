import type { ChatMessage } from "../domain/schemas.js";
import { evaluateVietnameseIntent } from "./intent-filter.js";
import type { RedactionCategory } from "./redactor.js";
import { safeSliceUtf16, toAsciiVietnamese } from "./text-normalize.js";

export const MAX_BUFFERED_HISTORY_MESSAGES = 24;
export const MAX_CONTEXT_MESSAGES = 5;
export const MAX_CONTEXT_CHARS = 1500;
export const MAX_CONTEXT_TOKEN_BUDGET = 600;

export interface RedactedMessageItem {
  readonly message: ChatMessage;
  readonly redactionCount: number;
  readonly categories: readonly RedactionCategory[];
}

export interface AdaptiveSelectionOptions {
  readonly focusFromIndex?: number;
  readonly candidateTopics?: readonly string[];
  readonly maxMessages?: number;
  readonly maxChars?: number;
}

export interface AdaptiveSelectionResult {
  readonly messages: readonly ChatMessage[];
  readonly selectedIndices: readonly number[];
  readonly mappedFocusFromIndex?: number;
  readonly combinedChars: number;
  readonly estimatedTokens: number;
  readonly truncated: boolean;
  readonly droppedNoiseCount: number;
  readonly redactionCount: number;
  readonly redactionCategories: readonly RedactionCategory[];
}

export function estimateTokenCount(chars: number): number {
  return chars <= 0 ? 0 : Math.ceil(chars / 3.5);
}

function matchesAnyTopic(text: string, candidateTopics?: readonly string[]): boolean {
  if (candidateTopics === undefined || candidateTopics.length === 0) return false;
  const ascii = toAsciiVietnamese(text);
  return candidateTopics.some((rawTopic) => {
    const clean = toAsciiVietnamese(rawTopic).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return clean.length >= 3 && new RegExp(`(?:^|[^a-z0-9])${clean}(?:$|[^a-z0-9])`).test(ascii);
  });
}

export function scoreSchedulingRelevance(text: string, candidateTopics?: readonly string[]): number {
  const ev = evaluateVietnameseIntent(text);
  if (ev.reason === "PAST_TENSE_ONLY") return 0;
  let score = ev.shouldExtract ? 5 : 0;
  if (ev.signals.includes("event_action")) score += 3;
  if (ev.signals.includes("reschedule")) score += 3;
  if (ev.signals.includes("date_cue")) score += 2;
  if (ev.signals.includes("clock_time")) score += 2;
  if (ev.signals.includes("part_of_day")) score += 1;
  if (matchesAnyTopic(text, candidateTopics)) score += 3;
  return score;
}

function finalizeSelection(
  items: readonly RedactedMessageItem[], chosenIndices: readonly number[], overrides: ReadonlyMap<number, ChatMessage>,
  truncated: boolean, droppedNoiseCount: number, focusFromIndex?: number
): AdaptiveSelectionResult {
  const sorted = [...chosenIndices].sort((a, b) => a - b);
  const categories = new Set<RedactionCategory>();
  const messages: ChatMessage[] = [];
  let combinedChars = 0;
  let redactionCount = 0;

  for (const idx of sorted) {
    const item = items[idx]!;
    const msg = overrides.get(idx) ?? item.message;
    messages.push(msg);
    combinedChars += msg.text.length;
    redactionCount += item.redactionCount;
    item.categories.forEach((cat) => categories.add(cat));
  }

  const mappedFocus = focusFromIndex !== undefined
    ? (() => { const pos = sorted.findIndex((o) => o >= focusFromIndex); return pos !== -1 ? pos : Math.max(0, messages.length - 1); })()
    : undefined;

  return {
    messages, selectedIndices: sorted, ...(mappedFocus !== undefined ? { mappedFocusFromIndex: mappedFocus } : {}),
    combinedChars, estimatedTokens: estimateTokenCount(combinedChars), truncated, droppedNoiseCount,
    redactionCount, redactionCategories: [...categories]
  };
}

function selectTailFallback(
  items: readonly RedactedMessageItem[], scores: readonly number[], maxMessages: number, maxChars: number, focusFromIndex?: number
): AdaptiveSelectionResult {
  const start = Math.max(0, items.length - maxMessages);
  let truncated = start > 0;
  const overrides = new Map<number, ChatMessage>();
  const chosen: number[] = [];
  let combinedChars = 0;

  for (let i = items.length - 1; i >= start; i -= 1) {
    const msg = items[i]!.message;
    if (chosen.length === 0 && msg.text.length > maxChars) {
      overrides.set(i, { ...msg, text: safeSliceUtf16(msg.text, maxChars).trim() });
      chosen.push(i);
      truncated = true;
      break;
    }
    if (combinedChars + msg.text.length > maxChars) { truncated = true; break; }
    chosen.push(i);
    combinedChars += msg.text.length;
  }

  const chosenSet = new Set(chosen);
  return finalizeSelection(items, chosen, overrides, truncated, scores.filter((s, idx) => s === 0 && !chosenSet.has(idx)).length, focusFromIndex);
}

export function selectAdaptiveContextMessages(
  items: readonly RedactedMessageItem[], options?: AdaptiveSelectionOptions
): AdaptiveSelectionResult {
  if (items.length === 0) {
    return {
      messages: [], selectedIndices: [], ...(options?.focusFromIndex !== undefined ? { mappedFocusFromIndex: 0 } : {}),
      combinedChars: 0, estimatedTokens: 0, truncated: false, droppedNoiseCount: 0, redactionCount: 0, redactionCategories: []
    };
  }
  const maxMessages = Math.max(1, options?.maxMessages ?? MAX_CONTEXT_MESSAGES);
  const maxChars = Math.max(1, options?.maxChars ?? MAX_CONTEXT_CHARS);
  const scores = items.map((it) => scoreSchedulingRelevance(it.message.text, options?.candidateTopics));

  if (items.length <= maxMessages || !scores.some((s) => s > 0)) {
    return selectTailFallback(items, scores, maxMessages, maxChars, options?.focusFromIndex);
  }

  const lastIdx = items.length - 1;
  const latestMsg = items[lastIdx]!.message;
  const overrides = new Map<number, ChatMessage>();
  if (latestMsg.text.length > maxChars) {
    overrides.set(lastIdx, { ...latestMsg, text: safeSliceUtf16(latestMsg.text, maxChars).trim() });
    return finalizeSelection(items, [lastIdx], overrides, true, scores.slice(0, lastIdx).filter((s) => s === 0).length, options?.focusFromIndex);
  }

  let usedChars = latestMsg.text.length;
  const focusIdx = options?.focusFromIndex;
  const rankedEarlier = Array.from({ length: lastIdx }, (_, i) => i)
    .filter((i) => scores[i]! > 0 || (focusIdx !== undefined && i >= focusIdx))
    .sort((a, b) => (scores[b]! - scores[a]!) || (b - a));

  const chosen = [lastIdx];
  for (const idx of rankedEarlier) {
    if (chosen.length >= maxMessages) break;
    const len = items[idx]!.message.text.length;
    if (usedChars + len <= maxChars) { chosen.push(idx); usedChars += len; }
  }
  const chosenSet = new Set(chosen);
  return finalizeSelection(items, chosen, overrides, chosen.length < items.length, scores.filter((s, idx) => s === 0 && !chosenSet.has(idx)).length, focusIdx);
}
