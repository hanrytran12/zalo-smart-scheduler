import { SuggestionRecordSchema, type SuggestionRecord } from "../domain/lifecycle.js";
import type { CompleteEventDraft, EventDraft, SavedEventTarget } from "../domain/schemas.js";
import { normalizeToCanonicalUtcInstant } from "../domain/temporal.js";
import { toAsciiVietnamese } from "../prefilter/text-normalize.js";

export const RESCHEDULE_AFTER_SAVED_NOTE =
  "Lịch cũ đã lưu trên Google Calendar — chọn Cập nhật lịch cũ hoặc Tạo lịch mới.";

export const RESCHEDULE_CUE_RE =
  /\b(?:doi sang|doi qua|doi lich|doi lai|doi gio|doi ngay|doi thanh|doi la|chuyen sang|chuyen qua|chuyen thanh|lui sang|lui qua|lui lai|lui thanh|han sang|han di|thoi\s+(?:doi|lui|sang|qua|luc|\d)|sua lai|cap nhat|thay doi|hoan|som hon|tre hon)\b/;

export const CANCEL_EVENT_CUE_RE =
  /\b(?:huy lich|huy buoi|huy cuoc|huy hop|huy hen|huy keo|bo lich|khong\s+(?:di|hop|gap|chay bo|tap)\b.{0,24}\bnua)\b/;

const TITLE_STOP_WORDS = new Set(["cuoc", "buoi", "lich", "su", "kien", "hen", "nhom", "team", "voi", "cua", "va", "o", "tai", "di"]);
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export type ConsolidationDecision =
  | { readonly action: "drop_saved_repeat" }
  | { readonly action: "update_saved_event"; readonly targetEvent: SavedEventTarget; readonly draft: EventDraft }
  | { readonly action: "cancel_saved_event"; readonly targetEvent: SavedEventTarget; readonly draft: EventDraft }
  | { readonly action: "create_new_reschedule_warning"; readonly draft: EventDraft }
  | { readonly action: "revise_existing"; readonly target: SuggestionRecord; readonly draft: EventDraft }
  | { readonly action: "create_new"; readonly draft: EventDraft };

function normalizeTitleTokens(title: string | null): string[] {
  if (title === null) return [];
  return toAsciiVietnamese(title).replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 2 && !TITLE_STOP_WORDS.has(w));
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
  try { return Date.parse(normalizeToCanonicalUtcInstant(draft.startISO)); } catch { return null; }
}

function extractDateKey(draft: EventDraft): string | null {
  if (draft.partialTemporal.knownDateISO !== null) return draft.partialTemporal.knownDateISO;
  return draft.startISO !== null && /^\d{4}-\d{2}-\d{2}/.test(draft.startISO) ? draft.startISO.slice(0, 10) : null;
}

function extractTimeKey(draft: EventDraft): string | null {
  if (draft.partialTemporal.knownTime24h !== null) return draft.partialTemporal.knownTime24h;
  return draft.startISO?.match(/T(\d{2}:\d{2})/)?.[1] ?? null;
}

function sameOrAdjacentDay(a: EventDraft, b: EventDraft): boolean {
  const msA = getCanonicalStartMs(a);
  const msB = getCanonicalStartMs(b);
  if (msA !== null && msB !== null) return Math.abs(msA - msB) <= ONE_DAY_MS;
  const dA = extractDateKey(a);
  const dB = extractDateKey(b);
  if (dA !== null && dB !== null) return dA === dB || Math.abs(Date.parse(dA) - Date.parse(dB)) <= ONE_DAY_MS;
  return dA === null || dB === null;
}

export function areSameEventSlot(a: EventDraft, b: EventDraft): boolean {
  const msA = getCanonicalStartMs(a);
  const msB = getCanonicalStartMs(b);
  const sameTime = (msA !== null && msB !== null && msA === msB) ||
    (extractDateKey(a) !== null && extractDateKey(a) === extractDateKey(b) && extractTimeKey(a) !== null && extractTimeKey(a) === extractTimeKey(b));
  return sameTime && haveSimilarTitles(a.title, b.title);
}

export function areRefiningSameEvent(existing: EventDraft, incoming: EventDraft, focusTexts: readonly string[]): boolean {
  if (areSameEventSlot(existing, incoming)) return true;
  const hasReschedule = RESCHEDULE_CUE_RE.test(toAsciiVietnamese(focusTexts.join(" ")));
  const similarTitle = haveSimilarTitles(existing.title, incoming.title);
  if (hasReschedule && similarTitle) return true;
  if (sameOrAdjacentDay(existing, incoming) && similarTitle) return true;
  return existing.status === "ambiguous" && similarTitle && sameOrAdjacentDay(existing, incoming);
}

export function attachRescheduleWarningNote(draft: EventDraft): EventDraft {
  const existingNote = draft.ambiguityNote?.trim();
  const combined = existingNote && !existingNote.includes("Lịch cũ đã lưu")
    ? `${existingNote} — ${RESCHEDULE_AFTER_SAVED_NOTE}`.slice(0, 200)
    : RESCHEDULE_AFTER_SAVED_NOTE;
  return { ...draft, ambiguityNote: combined };
}

function collectActiveSavedLatest(existingChatRecords: readonly SuggestionRecord[]): SuggestionRecord[] {
  const deletedIds = new Set(
    existingChatRecords.filter((r) => r.state === "Saved" && r.targetEvent?.mode === "cancel" && r.calendarEventId !== null).map((r) => r.calendarEventId!)
  );
  const byCalId = new Map<string, SuggestionRecord>();
  const noCalId: SuggestionRecord[] = [];
  const sorted = [...existingChatRecords].reverse().sort(
    (a, b) => (b.updatedAt - a.updatedAt) || (b.createdAt - a.createdAt)
      || (Number(b.targetEvent?.mode === "update") - Number(a.targetEvent?.mode === "update"))
  );
  for (const r of sorted) {
    if ((r.state !== "Saved" && r.state !== "Saving") || r.draft === null || r.targetEvent?.mode === "cancel") continue;
    if (r.calendarEventId === null) { noCalId.push(r); continue; }
    if (deletedIds.has(r.calendarEventId) || byCalId.has(r.calendarEventId)) continue;
    byCalId.set(r.calendarEventId, r);
  }
  return [...byCalId.values(), ...noCalId].sort((a, b) => b.updatedAt - a.updatedAt);
}

function buildSavedTarget(rec: SuggestionRecord, mode: "update" | "cancel"): SavedEventTarget | null {
  if (rec.calendarEventId === null || rec.draft === null || rec.draft.title === null || rec.draft.startISO === null || rec.draft.endISO === null) return null;
  return {
    calendarEventId: rec.calendarEventId, previousTitle: rec.draft.title,
    previousStartISO: rec.draft.startISO, previousEndISO: rec.draft.endISO,
    previousLocation: rec.draft.location, mode
  };
}

export function detectCancelSavedEvent(params: {
  readonly existingChatRecords: readonly SuggestionRecord[]; readonly focusTexts: readonly string[]; readonly incomingTitle?: string | null;
}): { readonly targetEvent: SavedEventTarget; readonly draft: EventDraft } | null {
  const focusAscii = toAsciiVietnamese(params.focusTexts.join(" "));
  if (!CANCEL_EVENT_CUE_RE.test(focusAscii)) return null;
  const savedList = collectActiveSavedLatest(params.existingChatRecords).filter((r) => r.state === "Saved");
  if (savedList.length === 0) return null;
  const matched = savedList.find((r) => {
    const title = r.draft?.title ?? null;
    if (params.incomingTitle) return haveSimilarTitles(title, params.incomingTitle);
    const tokens = normalizeTitleTokens(title);
    return (tokens.length > 0 && tokens.some((tok) => focusAscii.includes(tok))) || savedList.length === 1;
  });
  if (matched === undefined || matched.draft === null) return null;
  const targetEvent = buildSavedTarget(matched, "cancel");
  if (targetEvent === null) return null;
  const snippet = (params.focusTexts.at(-1)?.trim() || matched.draft.sourceSnippet).slice(0, 240);
  return {
    targetEvent,
    draft: {
      status: "found", title: targetEvent.previousTitle, startISO: targetEvent.previousStartISO, endISO: targetEvent.previousEndISO,
      location: targetEvent.previousLocation, partialTemporal: matched.draft.partialTemporal, missingFields: [],
      ambiguityNote: "Xác nhận xóa sự kiện đã lưu khỏi Google Calendar.", sourceSnippet: snippet
    }
  };
}

export function consolidateAutomaticDraft(params: {
  readonly incomingDraft: EventDraft; readonly existingChatRecords: readonly SuggestionRecord[]; readonly focusTexts: readonly string[];
}): ConsolidationDecision {
  const { incomingDraft, existingChatRecords, focusTexts } = params;
  const focusAscii = toAsciiVietnamese(focusTexts.join(" "));
  if (CANCEL_EVENT_CUE_RE.test(focusAscii)) {
    const cancel = detectCancelSavedEvent({ existingChatRecords, focusTexts, incomingTitle: incomingDraft.title });
    if (cancel !== null) return { action: "cancel_saved_event", targetEvent: cancel.targetEvent, draft: cancel.draft };
  }
  const hasReschedule = RESCHEDULE_CUE_RE.test(focusAscii);
  const saved = collectActiveSavedLatest(existingChatRecords);
  for (const rec of saved) {
    if (rec.draft === null) continue;
    if (areSameEventSlot(rec.draft, incomingDraft)) return { action: "drop_saved_repeat" };
    const topicMatch = haveSimilarTitles(rec.draft.title, incomingDraft.title);
    const sameDate = extractDateKey(rec.draft) !== null && extractDateKey(rec.draft) === extractDateKey(incomingDraft);
    const singleSavedReschedule = hasReschedule && saved.length === 1 && sameDate;
    if ((hasReschedule && topicMatch) || (topicMatch && sameDate) || singleSavedReschedule) {
      const target = rec.state === "Saved" ? buildSavedTarget(rec, "update") : null;
      const updatedDraft = attachRescheduleWarningNote(incomingDraft);
      return target !== null
        ? { action: "update_saved_event", targetEvent: target, draft: updatedDraft }
        : { action: "create_new_reschedule_warning", draft: updatedDraft };
    }
  }
  const active = [...existingChatRecords].filter((r) => r.state === "Suggested" && r.draft !== null).sort((a, b) => b.updatedAt - a.updatedAt);
  for (const rec of active) {
    if (rec.draft !== null && areRefiningSameEvent(rec.draft, incomingDraft, focusTexts)) return { action: "revise_existing", target: rec, draft: incomingDraft };
  }
  return { action: "create_new", draft: incomingDraft };
}

export function toSavedEventDraft(existing: EventDraft | null, complete: CompleteEventDraft): EventDraft {
  return {
    status: "found", title: complete.title, startISO: complete.startISO, endISO: complete.endISO, location: complete.location,
    partialTemporal: { knownDateISO: complete.startISO.slice(0, 10), knownTime24h: complete.startISO.slice(11, 16), meridiemHint: Number(complete.startISO.slice(11, 13)) < 12 ? "am" : "pm" },
    missingFields: [], ambiguityNote: existing?.ambiguityNote ?? null, sourceSnippet: complete.sourceSnippet
  };
}

export function reviseSuggestedRecord(
  target: SuggestionRecord, patch: { readonly draft: EventDraft; readonly confidence: number; readonly fingerprint: string }, nowMs: number
): SuggestionRecord {
  if (target.state !== "Suggested") throw new Error("Only Suggested records can be revised");
  return SuggestionRecordSchema.parse({ ...target, draftRevision: target.draftRevision + 1, draft: patch.draft, confidence: patch.confidence, fingerprint: patch.fingerprint, updatedAt: nowMs });
}
