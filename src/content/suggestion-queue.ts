import { isAllowedCalendarLinkUrl } from "../domain/endpoint-allowlist.js";
import type { EventMatchMetadata } from "../domain/event-match.js";
import { CompleteEventDraftSchema, type CompleteEventDraft, type EventDraft, type ExtractionSource, type SavedEventTarget } from "../domain/schemas.js";
import type { SemanticEventMetadata } from "../domain/semantic-lifecycle.js";
import { isValidCalendarDate, isValidTime24h } from "../domain/temporal.js";

export const MAX_SUGGESTION_QUEUE = 5;
export type CardSuggestionStatus = "suggested" | "saving" | "saved" | "failed";

export interface QueuedSuggestionItem {
  readonly suggestionId: string;
  readonly draftRevision: number;
  readonly chatId: string | null;
  readonly origin: ExtractionSource;
  readonly draft: EventDraft;
  readonly confidence: number | null;
  readonly status: CardSuggestionStatus;
  readonly errorMessage: string | null;
  readonly fallbackTemplateUrl: string | null;
  readonly htmlLink: string | null;
  readonly targetEvent?: SavedEventTarget | null;
  readonly candidateTargets?: readonly SavedEventTarget[] | null;
  readonly matchMetadata?: EventMatchMetadata | null;
  readonly semanticLifecycle?: SemanticEventMetadata | null;
}

export interface DraftEditValues {
  readonly title: string;
  readonly date: string;
  readonly startTime: string;
  readonly endTime: string;
  readonly location: string;
}

export function getLocalIsoOffset(now: Date = new Date()): string {
  const offsetMin = -now.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

export function extractOffsetFromIso(iso: string | null): string | null {
  return iso === null ? null : /(Z|[+-]\d{2}:\d{2})$/.exec(iso)?.[1] ?? null;
}

export function extractInitialEditValues(draft: EventDraft): DraftEditValues {
  return {
    title: draft.title ?? "",
    date: draft.startISO !== null ? draft.startISO.slice(0, 10) : draft.partialTemporal.knownDateISO ?? "",
    startTime: draft.startISO !== null ? draft.startISO.slice(11, 16) : draft.partialTemporal.knownTime24h ?? "",
    endTime: draft.endISO !== null ? draft.endISO.slice(11, 16) : "",
    location: draft.location ?? ""
  };
}

export function buildCompleteDraftFromEdits(
  baseDraft: EventDraft,
  edits: DraftEditValues,
  fallbackOffset: string = getLocalIsoOffset()
): { readonly ok: true; readonly draft: CompleteEventDraft } | { readonly ok: false; readonly reason: string } {
  const title = edits.title.trim();
  const date = edits.date.trim();
  const startTime = edits.startTime.trim();
  const endTime = edits.endTime.trim();
  const location = edits.location.trim();

  if (title.length === 0) return { ok: false, reason: "MISSING_TITLE" };
  if (!isValidCalendarDate(date)) return { ok: false, reason: "INVALID_DATE" };
  if (!isValidTime24h(startTime)) return { ok: false, reason: "INVALID_START_TIME" };
  if (!isValidTime24h(endTime)) return { ok: false, reason: "INVALID_END_TIME" };

  const offset = extractOffsetFromIso(baseDraft.startISO) ?? fallbackOffset;
  const preserveNextDayEnd =
    baseDraft.startISO !== null &&
    baseDraft.endISO !== null &&
    baseDraft.endISO.slice(0, 10) !== baseDraft.startISO.slice(0, 10) &&
    date === baseDraft.startISO.slice(0, 10) &&
    startTime === baseDraft.startISO.slice(11, 16) &&
    endTime === baseDraft.endISO.slice(11, 16);
  const endDate = preserveNextDayEnd && baseDraft.endISO !== null ? baseDraft.endISO.slice(0, 10) : date;
  const parsed = CompleteEventDraftSchema.safeParse({
    title,
    startISO: `${date}T${startTime}:00${offset}`,
    endISO: `${endDate}T${endTime}:00${offset}`,
    location: location.length > 0 ? location : null,
    sourceSnippet: baseDraft.sourceSnippet,
    missingFields: []
  });
  return parsed.success
    ? { ok: true, draft: parsed.data }
    : { ok: false, reason: parsed.error.issues[0]?.message ?? "INVALID_DRAFT" };
}

function sanitizeOptionalLink(url: string | null | undefined): string | null {
  return typeof url === "string" && isAllowedCalendarLinkUrl(url) ? url : null;
}

export class SuggestionQueueStore {
  private items: QueuedSuggestionItem[] = [];
  private activeIndex = 0;

  getAll(): readonly QueuedSuggestionItem[] { return this.items; }
  getSize(): number { return this.items.length; }
  getActiveIndex(): number { return this.items.length === 0 ? -1 : this.activeIndex; }
  getActive(): QueuedSuggestionItem | null { return this.items[this.activeIndex] ?? null; }
  getCounterLabel(): string { return this.items.length === 0 ? "0 / 0" : `${this.activeIndex + 1} / ${this.items.length}`; }

  enqueue(rawItem: QueuedSuggestionItem): void {
    const item: QueuedSuggestionItem = {
      ...rawItem,
      fallbackTemplateUrl: sanitizeOptionalLink(rawItem.fallbackTemplateUrl),
      htmlLink: sanitizeOptionalLink(rawItem.htmlLink)
    };
    const existingIdx = this.items.findIndex((x) => x.suggestionId === item.suggestionId);
    if (existingIdx >= 0) {
      const existing = this.items[existingIdx]!;
      if (existing.status === "saving" && item.draftRevision === existing.draftRevision) return;
      if (item.draftRevision >= existing.draftRevision) this.items[existingIdx] = item;
      return;
    }
    if (this.items.length >= MAX_SUGGESTION_QUEUE) {
      const evictIdx = this.items.findIndex((x) => x.status !== "saving");
      this.items.splice(evictIdx >= 0 ? evictIdx : 0, 1);
      if (this.activeIndex >= this.items.length) this.activeIndex = Math.max(0, this.items.length - 1);
    }
    this.items.push(item);
    this.activeIndex = this.items.length - 1;
  }

  update(
    suggestionId: string,
    patch: Partial<Pick<QueuedSuggestionItem, "status" | "errorMessage" | "fallbackTemplateUrl" | "htmlLink" | "draft" | "draftRevision" | "targetEvent">>
  ): boolean {
    const idx = this.items.findIndex((x) => x.suggestionId === suggestionId);
    if (idx < 0) return false;
    const prev = this.items[idx]!;
    this.items[idx] = {
      ...prev,
      ...patch,
      fallbackTemplateUrl: patch.fallbackTemplateUrl !== undefined ? sanitizeOptionalLink(patch.fallbackTemplateUrl) : prev.fallbackTemplateUrl,
      htmlLink: patch.htmlLink !== undefined ? sanitizeOptionalLink(patch.htmlLink) : prev.htmlLink
    };
    return true;
  }

  remove(suggestionId: string): boolean {
    const idx = this.items.findIndex((x) => x.suggestionId === suggestionId);
    if (idx < 0) return false;
    this.items.splice(idx, 1);
    this.activeIndex = this.items.length === 0 ? 0 : Math.min(this.activeIndex, this.items.length - 1);
    return true;
  }

  next(): QueuedSuggestionItem | null {
    if (this.items.length === 0) return null;
    this.activeIndex = (this.activeIndex + 1) % this.items.length;
    return this.getActive();
  }

  prev(): QueuedSuggestionItem | null {
    if (this.items.length === 0) return null;
    this.activeIndex = (this.activeIndex - 1 + this.items.length) % this.items.length;
    return this.getActive();
  }

  clearForChatSwitch(nextChatId: string | null): number {
    return this.clearMatching((item) => item.chatId !== null && item.chatId !== nextChatId);
  }

  clearMatching(predicate: (item: QueuedSuggestionItem) => boolean): number {
    const before = this.items.length;
    this.items = this.items.filter((item) => !predicate(item));
    this.activeIndex = this.items.length === 0 ? 0 : Math.min(this.activeIndex, this.items.length - 1);
    return before - this.items.length;
  }

  clearAll(): void {
    this.items = [];
    this.activeIndex = 0;
  }
}
