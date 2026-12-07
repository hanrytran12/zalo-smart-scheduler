import type { SuggestionRecord } from "../domain/lifecycle.js";
import type { MissingField } from "../domain/schemas.js";
import type { SemanticEventState } from "../domain/semantic-lifecycle.js";
import { redactSensitiveText } from "./redactor.js";
import { normalizeWhitespace, toAsciiVietnamese } from "./text-normalize.js";

export const MAX_EVENT_MEMORY_ITEMS = 4;
export const MAX_EVENT_MEMORY_CHARS = 420;

const TOPIC_STOPWORDS = new Set([
  "cuoc", "buoi", "lich", "su", "kien", "hen", "nhom", "team", "voi", "cua",
  "va", "tai", "nay", "mai", "nhe", "nha", "hop", "gap", "cho", "minh", "anh",
  "em", "chi", "ban", "cac", "ngay", "tuan", "thang", "sang", "trua", "chieu", "toi"
]);

export interface CompactEventMemoryEntry {
  readonly eventRef: string;
  readonly status: "unresolved_draft" | "saved_calendar_event";
  readonly semanticState: SemanticEventState;
  readonly title: string;
  readonly dateISO: string | null;
  readonly startTime24h: string | null;
  readonly location: string | null;
  readonly missingFields: readonly MissingField[];
}

export interface CompactEventMemory {
  readonly chatId: string;
  readonly entries: readonly CompactEventMemoryEntry[];
  readonly lines: readonly string[];
  readonly topics: readonly string[];
  readonly totalChars: number;
  readonly estimatedTokens: number;
}

function formatEntryLine(entry: CompactEventMemoryEntry): string {
  const tag = `${entry.status === "saved_calendar_event" ? "saved" : "draft"}:${entry.semanticState}`;
  const parts = [`- [${tag}] ${entry.title}`];
  parts.push(`date=${entry.dateISO ?? "?"}`);
  parts.push(`time=${entry.startTime24h ?? "?"}`);
  if (entry.location !== null && entry.location.length > 0) {
    parts.push(`loc=${entry.location}`);
  }
  if (entry.missingFields.length > 0) {
    parts.push(`missing=${entry.missingFields.join(",")}`);
  }
  return parts.join(" | ");
}

function collectTopics(entries: readonly CompactEventMemoryEntry[]): readonly string[] {
  const topics = new Set<string>();
  for (const e of entries) {
    const ascii = `${toAsciiVietnamese(e.title)} ${e.location !== null ? toAsciiVietnamese(e.location) : ""}`;
    for (const token of ascii.replace(/[^a-z0-9\s]/g, " ").split(/\s+/)) {
      if (token.length >= 3 && !TOPIC_STOPWORDS.has(token)) {
        topics.add(token);
      }
    }
  }
  return [...topics];
}

export function buildCompactEventMemory(
  chatId: string,
  records: readonly SuggestionRecord[],
  options?: { readonly maxItems?: number; readonly maxChars?: number }
): CompactEventMemory {
  const cleanChatId = chatId.trim();
  if (cleanChatId.length === 0) {
    return { chatId: "", entries: [], lines: [], topics: [], totalChars: 0, estimatedTokens: 0 };
  }
  const maxItems = Math.max(1, options?.maxItems ?? MAX_EVENT_MEMORY_ITEMS);
  const maxChars = Math.max(64, options?.maxChars ?? MAX_EVENT_MEMORY_CHARS);

  const cancelledCalIds = new Set(
    records
      .filter((r) => r.chatId === cleanChatId && r.state === "Saved" && r.targetEvent?.mode === "cancel" && r.calendarEventId !== null)
      .map((r) => r.calendarEventId!)
  );

  const sorted = records
    .filter((r) => r.chatId === cleanChatId && r.draft !== null && r.targetEvent?.mode !== "cancel" && (r.state === "Suggested" || r.state === "Saved" || r.state === "Saving"))
    .sort((a, b) => (b.updatedAt - a.updatedAt) || (b.createdAt - a.createdAt));

  const seenRefs = new Set<string>();
  const entries: CompactEventMemoryEntry[] = [];
  const lines: string[] = [];
  let totalChars = 0;

  for (const r of sorted) {
    if (entries.length >= maxItems) break;
    if (r.calendarEventId !== null && cancelledCalIds.has(r.calendarEventId)) continue;
    const eventRef = r.calendarEventId ?? r.suggestionId;
    if (seenRefs.has(eventRef)) continue;
    seenRefs.add(eventRef);

    const draft = r.draft!;
    const rawTitle = draft.title ?? draft.sourceSnippet.slice(0, 60);
    const title = redactSensitiveText(normalizeWhitespace(rawTitle)).redactedText.slice(0, 80);
    if (title.length === 0) continue;

    const rawLoc = draft.location ? normalizeWhitespace(draft.location) : null;
    const location = rawLoc ? redactSensitiveText(rawLoc).redactedText.slice(0, 60) : null;
    const dateISO = draft.partialTemporal.knownDateISO ?? (draft.startISO !== null ? draft.startISO.slice(0, 10) : null);
    const startTime24h = draft.partialTemporal.knownTime24h ?? (draft.startISO !== null && draft.startISO.length >= 16 ? draft.startISO.slice(11, 16) : null);

    const entry: CompactEventMemoryEntry = {
      eventRef,
      status: r.state === "Suggested" ? "unresolved_draft" : "saved_calendar_event",
      semanticState: r.semanticLifecycle?.semanticState ?? (r.state === "Suggested" && draft.status === "ambiguous" ? "Tentative" : "Confirmed"),
      title,
      dateISO,
      startTime24h,
      location,
      missingFields: draft.missingFields
    };
    const line = formatEntryLine(entry);
    const nextChars = totalChars + (lines.length > 0 ? 1 : 0) + line.length;
    if (nextChars > maxChars) break;
    entries.push(entry);
    lines.push(line);
    totalChars = nextChars;
  }

  return {
    chatId: cleanChatId,
    entries,
    lines,
    topics: collectTopics(entries),
    totalChars,
    estimatedTokens: Math.ceil(totalChars / 3.5)
  };
}
