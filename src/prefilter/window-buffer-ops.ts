import type { ChatMessage } from "../domain/schemas.js";
import { redactSensitiveText } from "./redactor.js";
import { normalizeWhitespace } from "./text-normalize.js";

export interface WindowRemovalCriteria {
  readonly messageIds?: ReadonlySet<string>;
  readonly normalizedTexts?: readonly string[];
}

export function upsertMessageInList(existing: readonly ChatMessage[], message: ChatMessage): ChatMessage[] {
  const stableId = message.sourceMessageId?.trim();
  if (stableId !== undefined && stableId.length > 0) {
    const idx = existing.findIndex((item) => item.sourceMessageId?.trim() === stableId);
    if (idx !== -1) {
      const next = [...existing];
      next[idx] = { ...message, sourceMessageId: stableId };
      return next;
    }
  }
  return [...existing, message];
}

export function removeMessagesFromList(
  existing: readonly ChatMessage[],
  criteria: WindowRemovalCriteria
): { readonly remaining: ChatMessage[]; readonly removedCount: number } {
  const ids = criteria.messageIds;
  const pendingPairs = (criteria.normalizedTexts ?? [])
    .map((t) => normalizeWhitespace(t))
    .filter((t) => t.length > 0)
    .map((raw) => ({ raw, redacted: redactSensitiveText(raw).redactedText }));
  const keep = existing.map(() => true);
  let removedCount = 0;

  const findPairIndex = (normMsg: string): number =>
    pendingPairs.findIndex((p) => p.raw === normMsg || p.redacted === normMsg);

  for (let i = existing.length - 1; i >= 0; i -= 1) {
    const msg = existing[i];
    if (msg === undefined) continue;
    const sid = msg.sourceMessageId?.trim();
    if (sid !== undefined && sid.length > 0 && ids?.has(sid)) {
      keep[i] = false;
      removedCount += 1;
      continue;
    }
    if (sid !== undefined && sid.length > 0) continue;
    const matchIdx = findPairIndex(normalizeWhitespace(msg.text));
    if (matchIdx !== -1) {
      pendingPairs.splice(matchIdx, 1);
      keep[i] = false;
      removedCount += 1;
    }
  }

  if (removedCount === 0 && pendingPairs.length > 0) {
    for (let i = existing.length - 1; i >= 0; i -= 1) {
      if (!keep[i]) continue;
      const msg = existing[i];
      if (msg === undefined) continue;
      const matchIdx = findPairIndex(normalizeWhitespace(msg.text));
      if (matchIdx !== -1) {
        pendingPairs.splice(matchIdx, 1);
        keep[i] = false;
        removedCount += 1;
      }
    }
  }

  const remaining = existing.filter((_m, idx) => keep[idx] === true);
  return { remaining, removedCount };
}
