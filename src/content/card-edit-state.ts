import { extractInitialEditValues, type DraftEditValues, type QueuedSuggestionItem } from "./suggestion-queue.js";

const DRAFT_EDIT_KEYS: readonly (keyof DraftEditValues)[] = ["title", "date", "startTime", "endTime", "location"];

export interface CardEditEntry {
  draftRevision: number;
  values: DraftEditValues;
  readonly dirtyFields: Set<keyof DraftEditValues>;
  pendingIncoming: DraftEditValues | null;
  hasUpdateConflict: boolean;
}

export class CardEditStateStore {
  private readonly entries = new Map<string, CardEditEntry>();

  syncAndGet(item: QueuedSuggestionItem): CardEditEntry {
    const incoming = extractInitialEditValues(item.draft);
    const existing = this.entries.get(item.suggestionId);
    if (existing === undefined) {
      const created: CardEditEntry = {
        draftRevision: item.draftRevision,
        values: { ...incoming },
        dirtyFields: new Set(),
        pendingIncoming: null,
        hasUpdateConflict: false
      };
      this.entries.set(item.suggestionId, created);
      return created;
    }
    if (item.draftRevision > existing.draftRevision) {
      const merged: Record<keyof DraftEditValues, string> = { ...existing.values };
      for (const key of DRAFT_EDIT_KEYS) {
        if (!existing.dirtyFields.has(key)) merged[key] = incoming[key];
      }
      const nextValues: DraftEditValues = merged;
      const hasConflict = [...existing.dirtyFields].some((key) => nextValues[key] !== incoming[key]);
      existing.draftRevision = item.draftRevision;
      existing.values = nextValues;
      existing.pendingIncoming = hasConflict ? incoming : null;
      existing.hasUpdateConflict = hasConflict;
    }
    return existing;
  }

  recordEdit(item: QueuedSuggestionItem, key: keyof DraftEditValues, value: string): DraftEditValues {
    const entry = this.syncAndGet(item);
    entry.dirtyFields.add(key);
    entry.values = { ...entry.values, [key]: value };
    if (entry.pendingIncoming !== null) {
      const incoming = entry.pendingIncoming;
      const stillConflicting = [...entry.dirtyFields].some((k) => entry.values[k] !== incoming[k]);
      entry.hasUpdateConflict = stillConflicting;
      if (!stillConflicting) entry.pendingIncoming = null;
    }
    return entry.values;
  }

  applyPending(suggestionId: string): boolean {
    const entry = this.entries.get(suggestionId);
    if (entry === undefined || !entry.hasUpdateConflict || entry.pendingIncoming === null) return false;
    entry.values = { ...entry.pendingIncoming };
    entry.dirtyFields.clear();
    entry.pendingIncoming = null;
    entry.hasUpdateConflict = false;
    return true;
  }

  prune(activeIds: ReadonlySet<string>): void {
    for (const id of this.entries.keys()) {
      if (!activeIds.has(id)) this.entries.delete(id);
    }
  }

  delete(suggestionId: string): void {
    this.entries.delete(suggestionId);
  }

  clear(): void {
    this.entries.clear();
  }
}
