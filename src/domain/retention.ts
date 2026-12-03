import type { SuggestionRecord } from "./lifecycle.js";
import type { EventWriteEntry, MessageDedupeEntry } from "./storage-schemas.js";

export const MSG_DEDUPE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MSG_DEDUPE_MAX_ENTRIES = 500;
export const EVENT_WRITES_TERMINAL_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const EVENT_WRITES_MAX_TERMINAL_ENTRIES = 500;
export const MAX_ACTIVE_SUGGESTED_QUEUE = 5;

export function pruneMessageDedupeEntries(
  entries: Readonly<Record<string, MessageDedupeEntry>>,
  nowMs: number,
  maxEntries = MSG_DEDUPE_MAX_ENTRIES
): Record<string, MessageDedupeEntry> {
  const active = Object.values(entries)
    .filter((entry) => entry.expiresAt > nowMs)
    .sort((a, b) => a.createdAt - b.createdAt);
  const bounded = active.length > maxEntries ? active.slice(active.length - maxEntries) : active;
  return Object.fromEntries(bounded.map((entry) => [entry.fingerprint, entry]));
}

export function pruneEventWriteEntries(
  entries: Readonly<Record<string, EventWriteEntry>>,
  nowMs: number,
  maxTerminal = EVENT_WRITES_MAX_TERMINAL_ENTRIES
): Record<string, EventWriteEntry> {
  const protectedEntries: EventWriteEntry[] = [];
  const terminalEntries: EventWriteEntry[] = [];

  for (const entry of Object.values(entries)) {
    if (entry.state === "saving" || entry.state === "unknown_external_outcome") {
      protectedEntries.push(entry);
    } else if (nowMs - entry.updatedAt <= EVENT_WRITES_TERMINAL_TTL_MS) {
      terminalEntries.push(entry);
    }
  }

  terminalEntries.sort((a, b) => a.updatedAt - b.updatedAt);
  const keptTerminal =
    terminalEntries.length > maxTerminal
      ? terminalEntries.slice(terminalEntries.length - maxTerminal)
      : terminalEntries;

  return Object.fromEntries(
    [...protectedEntries, ...keptTerminal].map((entry) => [entry.calendarEventId, entry])
  );
}

export function upsertBoundedSuggestionQueue(
  items: readonly SuggestionRecord[],
  incoming: SuggestionRecord,
  maxSuggested = MAX_ACTIVE_SUGGESTED_QUEUE
): SuggestionRecord[] {
  const next = items.filter((item) => item.suggestionId !== incoming.suggestionId);
  next.push(incoming);
  const suggested = next
    .filter((item) => item.state === "Suggested")
    .sort((a, b) => a.createdAt - b.createdAt);
  if (suggested.length <= maxSuggested) {
    return next;
  }
  const evictIds = new Set(
    suggested.slice(0, suggested.length - maxSuggested).map((item) => item.suggestionId)
  );
  return next.filter((item) => !evictIds.has(item.suggestionId));
}
