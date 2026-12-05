import { SuggestionRecordSchema, type SuggestionRecord } from "../domain/lifecycle.js";
import type { EventDraft } from "../domain/schemas.js";
import { normalizeToCanonicalUtcInstant } from "../domain/temporal.js";
import { toAsciiVietnamese } from "../prefilter/text-normalize.js";

export const RESCHEDULE_AFTER_SAVED_NOTE =
  "Lịch trước đó đã lưu trên Google Calendar — thao tác này sẽ tạo sự kiện mới (không tự sửa lịch cũ).";

export const RESCHEDULE_CUE_RE =
  /\b(?:doi sang|doi qua|doi lich|doi lai|doi gio|doi ngay|doi thanh|chuyen sang|chuyen qua|lui sang|lui qua|lui lai|thoi\s+(?:doi|lui|sang|qua|luc|\d)|sua lai|cap nhat|thay doi|hoan|som hon|tre hon)\b/;

const TITLE_STOP_WORDS = new Set(["cuoc", "buoi", "lich", "su", "kien", "hen", "nhom", "team", "voi", "cua", "va", "o", "tai"]);
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export type ConsolidationDecision =
  | { readonly action: "drop_saved_repeat" }
  | { readonly action: "create_new_reschedule_warning"; readonly draft: EventDraft }
  | { readonly action: "revise_existing"; readonly target: SuggestionRecord; readonly draft: EventDraft }
  | { readonly action: "create_new"; readonly draft: EventDraft };

function normalizeTitleTokens(title: string | null): string[] {
  if (title === null) return [];
  const ascii = toAsciiVietnamese(title).replace(/[^a-z0-9\s]/g, " ");
  return ascii.split(/\s+/).filter((w) => w.length >= 2 && !TITLE_STOP_WORDS.has(w));
}

export function haveSimilarTitles(titleA: string | null, titleB: string | null): boolean {
  if (titleA === null || titleB === null) return true;
  const asciiA = toAsciiVietnamese(titleA);
  const asciiB = toAsciiVietnamese(titleB);
  if (asciiA === asciiB || asciiA.includes(asciiB) || asciiB.includes(asciiA)) return true;
  const toksA = new Set(normalizeTitleTokens(titleA));
  const toksB = new Set(normalizeTitleTokens(titleB));
  if (toksA.size === 0 || toksB.size === 0) return true;
  let intersect = 0;
  for (const t of toksA) if (toksB.has(t)) intersect += 1;
  const union = toksA.size + toksB.size - intersect;
  return union > 0 && intersect / union >= 0.34;
}

function getCanonicalStartMs(draft: EventDraft): number | null {
  if (draft.startISO === null) return null;
  try { return Date.parse(normalizeToCanonicalUtcInstant(draft.startISO)); }
  catch { return null; }
}

function extractDateKey(draft: EventDraft): string | null {
  if (draft.partialTemporal.knownDateISO !== null) return draft.partialTemporal.knownDateISO;
  if (draft.startISO !== null && /^\d{4}-\d{2}-\d{2}/.test(draft.startISO)) return draft.startISO.slice(0, 10);
  return null;
}

function extractTimeKey(draft: EventDraft): string | null {
  if (draft.partialTemporal.knownTime24h !== null) return draft.partialTemporal.knownTime24h;
  const m = draft.startISO?.match(/T(\d{2}:\d{2})/);
  return m?.[1] ?? null;
}

function sameOrAdjacentDay(a: EventDraft, b: EventDraft): boolean {
  const msA = getCanonicalStartMs(a);
  const msB = getCanonicalStartMs(b);
  if (msA !== null && msB !== null) return Math.abs(msA - msB) <= ONE_DAY_MS;
  const dA = extractDateKey(a);
  const dB = extractDateKey(b);
  if (dA !== null && dB !== null) {
    return dA === dB || Math.abs(Date.parse(dA) - Date.parse(dB)) <= ONE_DAY_MS;
  }
  return dA === null || dB === null;
}

export function areSameEventSlot(a: EventDraft, b: EventDraft): boolean {
  const msA = getCanonicalStartMs(a);
  const msB = getCanonicalStartMs(b);
  const sameTime =
    (msA !== null && msB !== null && msA === msB) ||
    (extractDateKey(a) !== null && extractDateKey(a) === extractDateKey(b) && extractTimeKey(a) !== null && extractTimeKey(a) === extractTimeKey(b));
  return sameTime && haveSimilarTitles(a.title, b.title);
}

export function areRefiningSameEvent(existing: EventDraft, incoming: EventDraft, focusTexts: readonly string[]): boolean {
  if (areSameEventSlot(existing, incoming)) return true;
  const combinedFocus = toAsciiVietnamese(focusTexts.join(" "));
  const hasReschedule = RESCHEDULE_CUE_RE.test(combinedFocus);
  const similarTitle = haveSimilarTitles(existing.title, incoming.title);
  if (hasReschedule && similarTitle) return true;
  if (sameOrAdjacentDay(existing, incoming) && similarTitle) return true;
  return existing.status === "ambiguous" && similarTitle && sameOrAdjacentDay(existing, incoming);
}

export function attachRescheduleWarningNote(draft: EventDraft): EventDraft {
  const existingNote = draft.ambiguityNote?.trim();
  const combined = existingNote && !existingNote.includes("Lịch trước đó đã lưu")
    ? `${existingNote} — ${RESCHEDULE_AFTER_SAVED_NOTE}`.slice(0, 200)
    : RESCHEDULE_AFTER_SAVED_NOTE;
  return { ...draft, ambiguityNote: combined };
}

export function consolidateAutomaticDraft(params: {
  readonly incomingDraft: EventDraft;
  readonly existingChatRecords: readonly SuggestionRecord[];
  readonly focusTexts: readonly string[];
}): ConsolidationDecision {
  const { incomingDraft, existingChatRecords, focusTexts } = params;
  const hasReschedule = RESCHEDULE_CUE_RE.test(toAsciiVietnamese(focusTexts.join(" ")));
  const saved = [...existingChatRecords]
    .filter((r) => (r.state === "Saved" || r.state === "Saving") && r.draft !== null)
    .sort((a, b) => b.updatedAt - a.updatedAt);

  for (const rec of saved) {
    if (rec.draft === null) continue;
    if (areSameEventSlot(rec.draft, incomingDraft)) return { action: "drop_saved_repeat" };
    const topicMatch = haveSimilarTitles(rec.draft.title, incomingDraft.title);
    if ((hasReschedule && topicMatch) || (topicMatch && extractDateKey(rec.draft) === extractDateKey(incomingDraft))) {
      return { action: "create_new_reschedule_warning", draft: attachRescheduleWarningNote(incomingDraft) };
    }
  }

  const active = [...existingChatRecords]
    .filter((r) => r.state === "Suggested" && r.draft !== null)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  for (const rec of active) {
    if (rec.draft !== null && areRefiningSameEvent(rec.draft, incomingDraft, focusTexts)) {
      return { action: "revise_existing", target: rec, draft: incomingDraft };
    }
  }
  return { action: "create_new", draft: incomingDraft };
}

export function reviseSuggestedRecord(
  target: SuggestionRecord,
  patch: { readonly draft: EventDraft; readonly confidence: number; readonly fingerprint: string },
  nowMs: number
): SuggestionRecord {
  if (target.state !== "Suggested") throw new Error("Only Suggested records can be revised");
  return SuggestionRecordSchema.parse({
    ...target,
    draftRevision: target.draftRevision + 1,
    draft: patch.draft,
    confidence: patch.confidence,
    fingerprint: patch.fingerprint,
    updatedAt: nowMs
  });
}
