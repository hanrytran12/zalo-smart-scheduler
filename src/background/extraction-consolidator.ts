import type { EventMatchMetadata } from "../domain/event-match.js";
import { SuggestionRecordSchema, type SuggestionRecord } from "../domain/lifecycle.js";
import type { CompleteEventDraft, EventDraft, ExtractionSource, SavedEventTarget } from "../domain/schemas.js";
import { normalizeToCanonicalUtcInstant } from "../domain/temporal.js";
import {
  analyzeModificationIntent, assessTitleSimilarity, CANCEL_EVENT_CUE_RE, extractDateKey, extractTimeKey,
  isSameOrAdjacentDay, RESCHEDULE_CUE_RE, scoreSavedEventCandidate, type ScoredSavedCandidate
} from "./event-match-signals.js";

export { CANCEL_EVENT_CUE_RE, RESCHEDULE_CUE_RE };
export const RESCHEDULE_AFTER_SAVED_NOTE = "Lịch cũ đã lưu trên Google Calendar — chọn Cập nhật lịch cũ hoặc Tạo lịch mới.";
const AMBIGUOUS_TARGET_NOTE = "Có nhiều lịch đã lưu khớp ngữ cảnh — vui lòng chọn đúng lịch trước khi thao tác.";
const TENTATIVE_CHANGE_NOTE = "Yêu cầu thay đổi mang tính giả định hoặc chưa chốt — kiểm tra kỹ trước khi lưu.";

export type ConsolidationDecision =
  | { readonly action: "drop_saved_repeat"; readonly matchMetadata?: EventMatchMetadata }
  | { readonly action: "update_saved_event"; readonly targetEvent: SavedEventTarget; readonly draft: EventDraft; readonly matchMetadata: EventMatchMetadata }
  | { readonly action: "ambiguous_update_saved_event"; readonly candidateTargets: readonly SavedEventTarget[]; readonly draft: EventDraft; readonly matchMetadata: EventMatchMetadata }
  | { readonly action: "cancel_saved_event"; readonly targetEvent: SavedEventTarget; readonly draft: EventDraft; readonly matchMetadata: EventMatchMetadata }
  | { readonly action: "ambiguous_cancel_saved_event"; readonly candidateTargets: readonly SavedEventTarget[]; readonly draft: EventDraft; readonly matchMetadata: EventMatchMetadata }
  | { readonly action: "create_new_reschedule_warning"; readonly draft: EventDraft; readonly matchMetadata: EventMatchMetadata }
  | { readonly action: "revise_existing"; readonly target: SuggestionRecord; readonly draft: EventDraft; readonly matchMetadata: EventMatchMetadata }
  | { readonly action: "create_new"; readonly draft: EventDraft; readonly matchMetadata: EventMatchMetadata };

export function haveSimilarTitles(titleA: string | null, titleB: string | null): boolean {
  const level = assessTitleSimilarity(titleA, titleB).level;
  return level === "exact" || level === "strong";
}

function getCanonicalStartMs(draft: EventDraft): number | null {
  if (draft.startISO === null) return null;
  try { return Date.parse(normalizeToCanonicalUtcInstant(draft.startISO)); } catch { return null; }
}

export function areSameEventSlot(a: EventDraft, b: EventDraft): boolean {
  const msA = getCanonicalStartMs(a);
  const msB = getCanonicalStartMs(b);
  const sameTime = (msA !== null && msB !== null)
    ? msA === msB
    : (extractDateKey(a) !== null && extractDateKey(a) === extractDateKey(b) && extractTimeKey(a) !== null && extractTimeKey(a) === extractTimeKey(b));
  return sameTime && haveSimilarTitles(a.title, b.title);
}

export function areRefiningSameEvent(existing: EventDraft, incoming: EventDraft, focusTexts: readonly string[]): boolean {
  if (areSameEventSlot(existing, incoming)) return true;
  const titleEval = assessTitleSimilarity(existing.title, incoming.title);
  if (titleEval.level === "conflict") return false;
  const intent = analyzeModificationIntent(focusTexts);
  if (intent.kind === "reschedule" && intent.actionable && (titleEval.level === "exact" || titleEval.level === "strong")) return true;
  return existing.status === "ambiguous" && (titleEval.level === "exact" || titleEval.level === "strong") && isSameOrAdjacentDay(existing, incoming);
}

function attachNote(draft: EventDraft, note: string): EventDraft {
  const existingNote = draft.ambiguityNote?.trim();
  const combined = existingNote && !existingNote.includes(note.slice(0, 18)) ? `${existingNote} — ${note}`.slice(0, 200) : note;
  return { ...draft, ambiguityNote: combined };
}

function collectActiveSavedLatest(existingChatRecords: readonly SuggestionRecord[], chatId?: string | null): SuggestionRecord[] {
  const deletedIds = new Set(existingChatRecords.filter((r) => r.state === "Saved" && r.targetEvent?.mode === "cancel" && r.calendarEventId !== null).map((r) => r.calendarEventId!));
  const byCalId = new Map<string, SuggestionRecord>();
  const noCalId: SuggestionRecord[] = [];
  const sorted = [...existingChatRecords].reverse().sort((a, b) => (b.updatedAt - a.updatedAt) || (b.createdAt - a.createdAt));
  for (const r of sorted) {
    if (chatId != null && r.chatId !== chatId) continue;
    if ((r.state !== "Saved" && r.state !== "Saving") || r.draft === null || r.targetEvent?.mode === "cancel") continue;
    if (r.calendarEventId === null) { noCalId.push(r); continue; }
    if (deletedIds.has(r.calendarEventId) || byCalId.has(r.calendarEventId)) continue;
    byCalId.set(r.calendarEventId, r);
  }
  return [...byCalId.values(), ...noCalId].sort((a, b) => b.updatedAt - a.updatedAt);
}

function buildSavedTarget(rec: SuggestionRecord, mode: "update" | "cancel"): SavedEventTarget | null {
  if (rec.calendarEventId === null || rec.draft === null || rec.draft.title === null || rec.draft.startISO === null || rec.draft.endISO === null) return null;
  return { calendarEventId: rec.calendarEventId, previousTitle: rec.draft.title, previousStartISO: rec.draft.startISO, previousEndISO: rec.draft.endISO, previousLocation: rec.draft.location, mode };
}

type CandidateResolution =
  | { readonly kind: "unique"; readonly winner: ScoredSavedCandidate; readonly meta: EventMatchMetadata }
  | { readonly kind: "ambiguous"; readonly candidates: readonly ScoredSavedCandidate[]; readonly meta: EventMatchMetadata }
  | null;

function resolveSavedCandidates(scored: readonly ScoredSavedCandidate[], allCount: number, modelConfidence: number | null): CandidateResolution {
  const eligible = scored.filter((c) => !c.titleConflict && c.score >= 0.25).sort((a, b) => (b.score - a.score) || (b.record.updatedAt - a.record.updatedAt));
  if (eligible.length === 0) return null;
  const top1 = eligible[0]!;
  if (eligible.length === 1) {
    const hasTopicOrTime = top1.signals.some((s) => s !== "explicit_modification_cue" && s !== "focus_temporal_cue");
    const passesSingle = top1.score >= 0.48 || (allCount === 1 && top1.score >= 0.35 && top1.signals.includes("explicit_modification_cue") && hasTopicOrTime);
    return passesSingle ? { kind: "unique", winner: top1, meta: { resolution: "unique_target", ruleEvidenceScore: top1.score, modelConfidence, signals: top1.signals.slice(0, 12) } } : null;
  }
  const top2 = eligible[1]!;
  if (top1.score >= 0.60 && top1.score - top2.score >= 0.20) {
    return { kind: "unique", winner: top1, meta: { resolution: "unique_target", ruleEvidenceScore: top1.score, modelConfidence, signals: top1.signals.slice(0, 12) } };
  }
  const plausible = eligible.filter((c) => c.score >= Math.max(0.25, top1.score - 0.20)).slice(0, 5);
  return { kind: "ambiguous", candidates: plausible, meta: { resolution: "ambiguous_target", ruleEvidenceScore: top1.score, modelConfidence, signals: [...new Set([...top1.signals, "multiple_plausible_targets"])].slice(0, 12) } };
}

export function detectCancelSavedEvent(params: {
  readonly existingChatRecords: readonly SuggestionRecord[]; readonly focusTexts: readonly string[];
  readonly incomingTitle?: string | null; readonly chatId?: string | null; readonly modelConfidence?: number | null;
}) {
  const intent = analyzeModificationIntent(params.focusTexts);
  if (intent.kind !== "cancel" || !intent.actionable) return null;
  const savedList = collectActiveSavedLatest(params.existingChatRecords, params.chatId).filter((r) => r.state === "Saved");
  const scored: ScoredSavedCandidate[] = [];
  for (const rec of savedList) {
    const target = buildSavedTarget(rec, "cancel");
    if (target !== null) scored.push(scoreSavedEventCandidate({ rec, target, mode: "cancel", currentChatId: params.chatId ?? null, incomingDraft: null, focusTexts: params.focusTexts, intent }));
  }
  const res = resolveSavedCandidates(scored, savedList.length, params.modelConfidence ?? null);
  if (res === null) return null;
  const fallbackSnippet = res.kind === "unique" ? res.winner.record.draft!.sourceSnippet : res.candidates[0]!.record.draft!.sourceSnippet;
  const snippet = (params.focusTexts.at(-1)?.trim() || fallbackSnippet).slice(0, 240);
  if (res.kind === "unique") {
    const t = res.winner.target;
    return { kind: "unique" as const, targetEvent: t, matchMetadata: res.meta, draft: { status: "found" as const, title: t.previousTitle, startISO: t.previousStartISO, endISO: t.previousEndISO, location: t.previousLocation, partialTemporal: res.winner.record.draft!.partialTemporal, missingFields: [] as [], ambiguityNote: "Xác nhận xóa sự kiện đã lưu khỏi Google Calendar.", sourceSnippet: snippet } };
  }
  const first = res.candidates[0]!;
  return { kind: "ambiguous" as const, candidateTargets: res.candidates.map((c) => c.target), matchMetadata: res.meta, draft: { status: "found" as const, title: first.target.previousTitle, startISO: first.target.previousStartISO, endISO: first.target.previousEndISO, location: first.target.previousLocation, partialTemporal: first.record.draft!.partialTemporal, missingFields: [] as [], ambiguityNote: AMBIGUOUS_TARGET_NOTE, sourceSnippet: snippet } };
}

export function consolidateAutomaticDraft(params: {
  readonly incomingDraft: EventDraft; readonly existingChatRecords: readonly SuggestionRecord[];
  readonly focusTexts: readonly string[]; readonly chatId?: string | null; readonly modelConfidence?: number | null;
}): ConsolidationDecision {
  const { incomingDraft, existingChatRecords, focusTexts, chatId = null, modelConfidence = null } = params;
  const intent = analyzeModificationIntent(focusTexts);
  if (intent.kind === "cancel") {
    if (!intent.actionable) return { action: "drop_saved_repeat" };
    const cancel = detectCancelSavedEvent({ existingChatRecords, focusTexts, incomingTitle: incomingDraft.title, chatId, modelConfidence });
    if (cancel?.kind === "unique") return { action: "cancel_saved_event", targetEvent: cancel.targetEvent, draft: cancel.draft, matchMetadata: cancel.matchMetadata };
    if (cancel?.kind === "ambiguous") return { action: "ambiguous_cancel_saved_event", candidateTargets: cancel.candidateTargets, draft: cancel.draft, matchMetadata: cancel.matchMetadata };
  }
  const saved = collectActiveSavedLatest(existingChatRecords, chatId);
  if (saved.some((rec) => rec.draft !== null && areSameEventSlot(rec.draft, incomingDraft))) return { action: "drop_saved_repeat" };
  if (intent.kind === "reschedule") {
    if (intent.negated) return { action: "drop_saved_repeat" };
    if (intent.hypothetical || intent.questionOrTentative) {
      return { action: "create_new", draft: { ...attachNote(incomingDraft, TENTATIVE_CHANGE_NOTE), status: "ambiguous" }, matchMetadata: { resolution: "new_event", ruleEvidenceScore: 0, modelConfidence, signals: ["tentative_or_hypothetical_reschedule"] } };
    }
    const scored = saved.map((rec) => {
      const target = buildSavedTarget(rec, "update") ?? { calendarEventId: "a0000", previousTitle: rec.draft?.title ?? "Event", previousStartISO: rec.draft?.startISO ?? "2026-01-01T00:00:00Z", previousEndISO: rec.draft?.endISO ?? "2026-01-01T01:00:00Z", previousLocation: rec.draft?.location ?? null, mode: "update" as const };
      return scoreSavedEventCandidate({ rec, target, mode: "update", currentChatId: chatId, incomingDraft, focusTexts, intent });
    });
    const res = resolveSavedCandidates(scored, saved.length, modelConfidence);
    if (res?.kind === "unique") {
      const updatedDraft = attachNote(incomingDraft, RESCHEDULE_AFTER_SAVED_NOTE);
      return res.winner.record.state === "Saved" && res.winner.record.calendarEventId !== null
        ? { action: "update_saved_event", targetEvent: res.winner.target, draft: updatedDraft, matchMetadata: res.meta }
        : { action: "create_new_reschedule_warning", draft: updatedDraft, matchMetadata: res.meta };
    }
    if (res?.kind === "ambiguous") {
      const savedTargets = res.candidates.filter((c) => c.record.state === "Saved" && c.record.calendarEventId !== null).map((c) => c.target);
      if (savedTargets.length >= 2) return { action: "ambiguous_update_saved_event", candidateTargets: savedTargets, draft: attachNote(incomingDraft, AMBIGUOUS_TARGET_NOTE), matchMetadata: res.meta };
    }
  }
  const active = [...existingChatRecords].filter((r) => (chatId == null || r.chatId === chatId) && r.state === "Suggested" && r.draft !== null).sort((a, b) => b.updatedAt - a.updatedAt);
  const matchingActive = active.filter((rec) => rec.draft !== null && areRefiningSameEvent(rec.draft, incomingDraft, focusTexts));
  if (matchingActive.length === 1) {
    return { action: "revise_existing", target: matchingActive[0]!, draft: incomingDraft, matchMetadata: { resolution: "unique_target", ruleEvidenceScore: 0.7, modelConfidence, signals: ["revise_unsaved_draft"] } };
  }
  return { action: "create_new", draft: incomingDraft, matchMetadata: { resolution: "new_event", ruleEvidenceScore: 0, modelConfidence, signals: ["no_matching_saved_event"] } };
}

export function resolveExtractionConsolidation(params: {
  readonly origin: ExtractionSource; readonly chatId: string | null; readonly incomingDraft: EventDraft | null;
  readonly modelConfidence: number | null; readonly existingChatRecords: readonly SuggestionRecord[]; readonly focusTexts: readonly string[];
}): ConsolidationDecision {
  const { origin, chatId, incomingDraft, modelConfidence, existingChatRecords, focusTexts } = params;
  if (incomingDraft === null) {
    const cancel = origin === "automatic" && chatId !== null ? detectCancelSavedEvent({ existingChatRecords, focusTexts, chatId, modelConfidence: null }) : null;
    if (cancel?.kind === "unique") return { action: "cancel_saved_event", targetEvent: cancel.targetEvent, draft: cancel.draft, matchMetadata: cancel.matchMetadata };
    if (cancel?.kind === "ambiguous") return { action: "ambiguous_cancel_saved_event", candidateTargets: cancel.candidateTargets, draft: cancel.draft, matchMetadata: cancel.matchMetadata };
    return { action: "drop_saved_repeat" };
  }
  return origin === "automatic" && chatId !== null
    ? consolidateAutomaticDraft({ incomingDraft, existingChatRecords, focusTexts, chatId, modelConfidence })
    : { action: "create_new", draft: incomingDraft, matchMetadata: { resolution: "new_event", ruleEvidenceScore: 0, modelConfidence, signals: ["non_automatic_source"] } };
}
export function toSavedEventDraft(existing: EventDraft | null, complete: CompleteEventDraft): EventDraft {
  return {
    status: "found", title: complete.title, startISO: complete.startISO, endISO: complete.endISO, location: complete.location,
    partialTemporal: { knownDateISO: complete.startISO.slice(0, 10), knownTime24h: complete.startISO.slice(11, 16), meridiemHint: Number(complete.startISO.slice(11, 13)) < 12 ? "am" : "pm" },
    missingFields: [], ambiguityNote: existing?.ambiguityNote ?? null, sourceSnippet: complete.sourceSnippet
  };
}
export function reviseSuggestedRecord(
  target: SuggestionRecord, patch: { readonly draft: EventDraft; readonly confidence: number | null; readonly fingerprint: string; readonly matchMetadata?: EventMatchMetadata }, nowMs: number
): SuggestionRecord {
  if (target.state !== "Suggested") throw new Error("Only Suggested records can be revised");
  return SuggestionRecordSchema.parse({ ...target, draftRevision: target.draftRevision + 1, draft: patch.draft, confidence: patch.confidence, fingerprint: patch.fingerprint, ...(patch.matchMetadata !== undefined ? { matchMetadata: patch.matchMetadata } : {}), updatedAt: nowMs });
}
