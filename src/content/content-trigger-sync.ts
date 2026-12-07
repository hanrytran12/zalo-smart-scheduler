import { CandidateTargetListSchema, EventMatchMetadataSchema, type EventMatchMetadata } from "../domain/event-match.js";
import type { ExtensionRequest, ExtensionResponse } from "../domain/messages.js";
import { EventDraftSchema, ExtractionSourceSchema, SavedEventTargetSchema, type ChatMessage, type EventDraft, type ExtractionSource, type SavedEventTarget } from "../domain/schemas.js";
import { SemanticEventMetadataSchema, type SemanticEventMetadata } from "../domain/semantic-lifecycle.js";
import { normalizeWhitespace, toAsciiVietnamese } from "../prefilter/text-normalize.js";
import type { ZaloDomSelectors } from "./dom-selectors.js";
import type { QueuedSuggestionItem } from "./suggestion-queue.js";
import type { MessagesRemovedEvent, NewMessageWindowEvent } from "./dom-message-tracker.js";

export interface ContentPushMessage {
  readonly type: "PUSH_SUGGESTION" | "CLEAR_SUGGESTIONS" | "PUSH_NOTICE";
  readonly item?: QueuedSuggestionItem;
  readonly chatId?: string;
  readonly notice?: { readonly message: string; readonly tone: "info" | "error" };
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
  readonly debounceMs?: number;
}

export interface ContentExtractionReply {
  readonly status: "suggested" | "not_found" | "skipped";
  readonly suggestionId?: string;
  readonly draftRevision?: number;
  readonly chatId?: string | null;
  readonly origin?: ExtractionSource;
  readonly draft?: EventDraft;
  readonly confidence?: number | null;
  readonly targetEvent?: SavedEventTarget | null;
  readonly candidateTargets?: readonly SavedEventTarget[] | null;
  readonly matchMetadata?: EventMatchMetadata | null;
  readonly semanticLifecycle?: SemanticEventMetadata | null;
}

export interface ContentCalendarSaveReply {
  readonly saved?: boolean;
  readonly deleted?: boolean;
  readonly calendarEventId?: string;
  readonly htmlLink?: string | null;
  readonly fallbackTemplateUrl?: string | null;
  readonly errorMessage?: string | null;
}

export interface TriggerMessageRef {
  readonly id?: string;
  readonly asciiText: string;
}

interface TrackedAutoSuggestion {
  readonly suggestionId: string;
  draftRevision: number;
  readonly chatId: string | null;
  asciiSnippet: string;
  readonly refs: TriggerMessageRef[];
}

export class AutoTriggerTracker {
  private readonly items = new Map<string, TrackedAutoSuggestion>();
  private readonly protectedIds = new Set<string>();

  markProtected(suggestionId: string): void { this.protectedIds.add(suggestionId); }
  unmarkProtected(suggestionId: string): void { this.protectedIds.delete(suggestionId); }
  delete(suggestionId: string): void { this.items.delete(suggestionId); this.protectedIds.delete(suggestionId); }
  clearAll(): void { this.items.clear(); this.protectedIds.clear(); }

  clearForChatSwitch(nextChatId: string | null): void {
    for (const [id, entry] of this.items.entries()) {
      if (entry.chatId !== null && entry.chatId !== nextChatId && !this.protectedIds.has(id)) this.items.delete(id);
    }
  }

  recordSuggestion(
    suggestionId: string,
    draftRevision: number,
    chatId: string | null,
    sourceSnippet: string,
    messages: readonly ChatMessage[]
  ): void {
    const existing = this.items.get(suggestionId);
    const refs = existing?.refs ?? [];
    for (const msg of messages) {
      const asciiText = toAsciiVietnamese(msg.text);
      const id = msg.sourceMessageId?.trim();
      const dup = refs.some((r) => (id && r.id === id) || (!id && r.asciiText === asciiText));
      if (!dup) refs.push(id ? { id, asciiText } : { asciiText });
    }
    this.items.set(suggestionId, { suggestionId, draftRevision, chatId, asciiSnippet: toAsciiVietnamese(sourceSnippet), refs });
  }

  findMatchesForRemoval(evt: MessagesRemovedEvent): Array<{ readonly suggestionId: string; readonly draftRevision: number }> {
    const removedIds = new Set<string>();
    const removedTexts: string[] = [];
    for (const msg of evt.removedMessages) {
      const sid = msg.sourceMessageId?.trim();
      if (sid) removedIds.add(sid);
      const ascii = toAsciiVietnamese(msg.text);
      if (ascii.length >= 4) removedTexts.push(ascii);
    }
    const matches: Array<{ readonly suggestionId: string; readonly draftRevision: number }> = [];
    for (const entry of this.items.values()) {
      if (this.protectedIds.has(entry.suggestionId)) continue;
      if (entry.chatId !== null && entry.chatId !== evt.chatId) continue;
      const hitById = entry.refs.some((r) => r.id !== undefined && removedIds.has(r.id));
      const hitByText = removedTexts.some((txt) =>
        entry.refs.some((r) => r.asciiText === txt || (r.asciiText.length >= 4 && (r.asciiText.includes(txt) || txt.includes(r.asciiText)))) ||
        (entry.asciiSnippet.length >= 4 && (entry.asciiSnippet.includes(txt) || txt.includes(entry.asciiSnippet)))
      );
      if (hitById || hitByText) matches.push({ suggestionId: entry.suggestionId, draftRevision: entry.draftRevision });
    }
    return matches;
  }
}

export function filterRemainingFocusMessages(focusMessages: readonly ChatMessage[], removedMessages: readonly ChatMessage[]): ChatMessage[] {
  const removedIds = new Set(removedMessages.map((m) => m.sourceMessageId?.trim()).filter((v): v is string => Boolean(v)));
  const removedNorm = new Set(removedMessages.map((m) => normalizeWhitespace(m.text)).filter((v) => v.length > 0));
  return focusMessages.filter((msg) => {
    const sid = msg.sourceMessageId?.trim();
    if (sid && removedIds.has(sid)) return false;
    return !(!sid && removedNorm.has(normalizeWhitespace(msg.text)));
  });
}

export function mergeBurstEvents(previous: NewMessageWindowEvent | null, incoming: NewMessageWindowEvent): NewMessageWindowEvent {
  if (previous === null || previous.chatId !== incoming.chatId || previous.chatSwitchEpoch !== incoming.chatSwitchEpoch) return incoming;
  const combinedFocus = [...(previous.focusMessages ?? [previous.latestMessage])];
  for (const m of incoming.focusMessages ?? [incoming.latestMessage]) {
    const sid = m.sourceMessageId?.trim();
    if (!combinedFocus.some((f) => (sid && f.sourceMessageId?.trim() === sid) || f === m)) combinedFocus.push(m);
  }
  return { ...incoming, focusMessages: combinedFocus };
}

export function formatReferenceTimeIso(nowMs: number, offset: string): string {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(offset);
  const offsetMin = m ? (m[1] === "+" ? 1 : -1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  const d = new Date(nowMs + offsetMin * 60_000);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}${offset}`;
}

export function parseValidSuggestionReply(
  response: ExtensionResponse<ContentExtractionReply>, expectedChatId: string
): { readonly suggestionId: string; readonly draftRevision: number; readonly origin: ExtractionSource; readonly draft: EventDraft; readonly confidence: number | null; readonly targetEvent?: SavedEventTarget; readonly candidateTargets?: readonly SavedEventTarget[]; readonly matchMetadata?: EventMatchMetadata; readonly semanticLifecycle?: SemanticEventMetadata } | null {
  if (!response.ok || response.data.status !== "suggested" || typeof response.data.suggestionId !== "string" || response.data.suggestionId.trim().length === 0) return null;
  if (response.data.chatId !== undefined && response.data.chatId !== null && response.data.chatId !== expectedChatId) return null;
  const parsedDraft = EventDraftSchema.safeParse(response.data.draft);
  if (!parsedDraft.success) return null;
  let targetEvent: SavedEventTarget | undefined;
  if (response.data.targetEvent !== undefined && response.data.targetEvent !== null) {
    const parsedTarget = SavedEventTargetSchema.safeParse(response.data.targetEvent);
    if (!parsedTarget.success) return null;
    targetEvent = parsedTarget.data;
  }
  let candidateTargets: readonly SavedEventTarget[] | undefined;
  if (response.data.candidateTargets !== undefined && response.data.candidateTargets !== null) {
    const parsedCands = CandidateTargetListSchema.safeParse(response.data.candidateTargets);
    if (!parsedCands.success) return null;
    candidateTargets = parsedCands.data;
  }
  const parsedMeta = response.data.matchMetadata != null ? EventMatchMetadataSchema.safeParse(response.data.matchMetadata) : null;
  if (parsedMeta !== null && !parsedMeta.success) return null;
  const parsedSem = response.data.semanticLifecycle != null ? SemanticEventMetadataSchema.safeParse(response.data.semanticLifecycle) : null;
  if (parsedSem !== null && !parsedSem.success) return null;
  const parsedOrigin = response.data.origin !== undefined ? ExtractionSourceSchema.safeParse(response.data.origin) : null;
  const rev = typeof response.data.draftRevision === "number" && Number.isInteger(response.data.draftRevision) && response.data.draftRevision >= 0 ? response.data.draftRevision : 0;
  return {
    suggestionId: response.data.suggestionId, draftRevision: rev,
    origin: parsedOrigin?.success ? parsedOrigin.data : "automatic", draft: parsedDraft.data,
    confidence: typeof response.data.confidence === "number" ? response.data.confidence : null,
    ...(targetEvent !== undefined ? { targetEvent } : {}),
    ...(candidateTargets !== undefined ? { candidateTargets } : {}),
    ...(parsedMeta?.success ? { matchMetadata: parsedMeta.data } : {}),
    ...(parsedSem?.success ? { semanticLifecycle: parsedSem.data } : {})
  };
}

export function buildSaveResultPatch(res: ExtensionResponse<ContentCalendarSaveReply>) {
  const savedOk = res.ok && res.data.saved !== false && !res.data.errorMessage;
  if (savedOk) return { savedOk: true as const, patch: { status: "saved" as const, htmlLink: res.data.htmlLink ?? null, fallbackTemplateUrl: null, errorMessage: null } };
  return res.ok
    ? { savedOk: false as const, patch: { status: "failed" as const, errorMessage: res.data.errorMessage ?? "Lưu lịch thất bại", fallbackTemplateUrl: res.data.fallbackTemplateUrl ?? null } }
    : { savedOk: false as const, patch: { status: "failed" as const, errorMessage: res.error.message, fallbackTemplateUrl: null } };
}
