import type { ChatMessage, ExtractionSource } from "../domain/schemas.js";
import {
  buildSingleChatContextWindow,
  buildStableMessageIdentity,
  estimateTokenCount,
  MAX_CONTEXT_CHARS,
  type StableMessageIdentity
} from "./context-window.js";
import { evaluatePrefilterWindow, type IntentSignal } from "./intent-filter.js";
import { redactSensitiveText, type RedactionCategory } from "./redactor.js";
import { normalizeWhitespace, safeSliceUtf16 } from "./text-normalize.js";

export interface AutomaticPrefilterSkip {
  readonly shouldExtract: false;
  readonly source: "automatic";
  readonly chatId: string;
  readonly reason: string;
  readonly signals: readonly IntentSignal[];
  readonly redactionCount: number;
  readonly redactionCategories: readonly RedactionCategory[];
}

export interface AutomaticPrefilterReady {
  readonly shouldExtract: true;
  readonly source: "automatic";
  readonly chatId: string;
  readonly messages: readonly ChatMessage[];
  readonly combinedChars: number;
  readonly estimatedTokens: number;
  readonly truncated: boolean;
  readonly droppedNoiseCount: number;
  readonly mappedFocusFromIndex?: number;
  readonly signals: readonly IntentSignal[];
  readonly latestMessageIdentity: StableMessageIdentity;
  readonly redactionCount: number;
  readonly redactionCategories: readonly RedactionCategory[];
}

export type AutomaticPrefilterResult = AutomaticPrefilterSkip | AutomaticPrefilterReady;

export interface DirectExtractionSkip {
  readonly shouldExtract: false;
  readonly source: Extract<ExtractionSource, "context_menu" | "manual_input">;
  readonly reason: "EMPTY_INPUT";
  readonly redactionCount: number;
  readonly redactionCategories: readonly RedactionCategory[];
}

export interface DirectExtractionReady {
  readonly shouldExtract: true;
  readonly source: Extract<ExtractionSource, "context_menu" | "manual_input">;
  readonly redactedText: string;
  readonly truncated: boolean;
  readonly redactionCount: number;
  readonly redactionCategories: readonly RedactionCategory[];
}

export type DirectExtractionResult = DirectExtractionSkip | DirectExtractionReady;

export async function prepareAutomaticExtraction(input: {
  readonly chatId: string;
  readonly messages: readonly ChatMessage[];
  readonly focusFromIndex?: number;
  readonly candidateTopics?: readonly string[];
}): Promise<AutomaticPrefilterResult> {
  // buildSingleChatContextWindow fails closed on cross-chat mixing, buffers up to 24 redacted items,
  // runs mandatory redaction before adaptive relevance selection and 1,500-char UTF-16-safe slicing.
  const window = buildSingleChatContextWindow(input.chatId, input.messages, {
    ...(input.focusFromIndex !== undefined ? { focusFromIndex: input.focusFromIndex } : {}),
    ...(input.candidateTopics !== undefined ? { candidateTopics: input.candidateTopics } : {})
  });
  if (window.messages.length === 0) {
    return {
      shouldExtract: false,
      source: "automatic",
      chatId: window.chatId,
      reason: "EMPTY_WINDOW",
      signals: [],
      redactionCount: window.redactionCount,
      redactionCategories: window.redactionCategories
    };
  }

  const evaluation = evaluatePrefilterWindow(window.messages);
  if (!evaluation.shouldExtract) {
    return {
      shouldExtract: false,
      source: "automatic",
      chatId: window.chatId,
      reason: evaluation.reason,
      signals: evaluation.signals,
      redactionCount: window.redactionCount,
      redactionCategories: window.redactionCategories
    };
  }

  const latest = window.messages[window.messages.length - 1];
  if (latest === undefined) {
    return {
      shouldExtract: false,
      source: "automatic",
      chatId: window.chatId,
      reason: "EMPTY_WINDOW",
      signals: [],
      redactionCount: window.redactionCount,
      redactionCategories: window.redactionCategories
    };
  }

  const latestMessageIdentity = await buildStableMessageIdentity(latest);
  return {
    shouldExtract: true,
    source: "automatic",
    chatId: window.chatId,
    messages: window.messages,
    combinedChars: window.combinedChars,
    estimatedTokens: window.estimatedTokens,
    truncated: window.truncated,
    droppedNoiseCount: window.droppedNoiseCount,
    ...(window.mappedFocusFromIndex !== undefined ? { mappedFocusFromIndex: window.mappedFocusFromIndex } : {}),
    signals: evaluation.signals,
    latestMessageIdentity,
    redactionCount: window.redactionCount,
    redactionCategories: window.redactionCategories
  };
}

function prepareDirectSourceExtraction(
  source: Extract<ExtractionSource, "context_menu" | "manual_input">,
  rawText: string
): DirectExtractionResult {
  const normalized = normalizeWhitespace(rawText);
  if (normalized.length === 0) {
    return {
      shouldExtract: false,
      source,
      reason: "EMPTY_INPUT",
      redactionCount: 0,
      redactionCategories: []
    };
  }

  // Mandatory redaction BEFORE UTF-16-safe truncation so boundary secrets never leak partially.
  const redacted = redactSensitiveText(normalized);
  const truncated = redacted.redactedText.length > MAX_CONTEXT_CHARS;
  const boundedText = truncated
    ? safeSliceUtf16(redacted.redactedText, MAX_CONTEXT_CHARS).trim()
    : redacted.redactedText;

  return {
    shouldExtract: true,
    source,
    redactedText: boundedText,
    truncated,
    redactionCount: redacted.redactionCount,
    redactionCategories: redacted.categories
  };
}

export function prepareContextMenuExtraction(selectedText: string): DirectExtractionResult {
  return prepareDirectSourceExtraction("context_menu", selectedText);
}

export function prepareManualExtraction(text: string): DirectExtractionResult {
  return prepareDirectSourceExtraction("manual_input", text);
}

export { estimateTokenCount };
