import type { EventMatchMetadata } from "../domain/event-match.js";
import { SuggestionRecordSchema, type SuggestionRecord } from "../domain/lifecycle.js";
import type { CompleteEventDraft, EventDraft, ExtractionSource, SavedEventTarget } from "../domain/schemas.js";
import {
  appendSemanticTransition, classifyConversationSemantics,
  type ExtractionIntentAction, type SemanticEventMetadata, type SemanticEventState
} from "../domain/semantic-lifecycle.js";
import { normalizeToCanonicalUtcInstant } from "../domain/temporal.js";
import {
  AMBIGUOUS_TARGET_NOTE, buildSavedTarget, collectActiveSavedLatest, detectCancelSavedEvent, resolveSavedCandidates
} from "./event-candidate-resolver.js";
import {
  analyzeModificationIntent, assessTitleSimilarity, CANCEL_EVENT_CUE_RE, extractDateKey, extractTimeKey,
  isSameOrAdjacentDay, RESCHEDULE_CUE_RE, scoreSavedEventCandidate
} from "./event-match-signals.js";

export { CANCEL_EVENT_CUE_RE, detectCancelSavedEvent, RESCHEDULE_CUE_RE };
export const RESCHEDULE_AFTER_SAVED_NOTE = "Lịch cũ đã lưu trên Google Calendar — chọn Cập nhật lịch cũ hoặc Tạo lịch mới.";
const TENTATIVE_CHANGE_NOTE = "Yêu cầu thay đổi mang tính giả định hoặc chưa chốt — kiểm tra kỹ trước khi lưu.";

export type ConsolidationDecision =
  | { readonly action: "drop_saved_repeat"; readonly matchMetadata?: EventMatchMetadata }
  | { readonly action: "update_saved_event"; readonly targetEvent: SavedEventTarget; readonly draft: EventDraft; readonly matchMetadata: EventMatchMetadata; readonly semanticLifecycle?: SemanticEventMetadata }
  | { readonly action: "ambiguous_update_saved_event"; readonly candidateTargets: readonly SavedEventTarget[]; readonly draft: EventDraft; readonly matchMetadata: EventMatchMetadata; readonly semanticLifecycle?: SemanticEventMetadata }
  | { readonly action: "cancel_saved_event"; readonly targetEvent: SavedEventTarget; readonly draft: EventDraft; readonly matchMetadata: EventMatchMetadata; readonly semanticLifecycle?: SemanticEventMetadata }
  | { readonly action: "ambiguous_cancel_saved_event"; readonly candidateTargets: readonly SavedEventTarget[]; readonly draft: EventDraft; readonly matchMetadata: EventMatchMetadata; readonly semanticLifecycle?: SemanticEventMetadata }
  | { readonly action: "create_new_reschedule_warning"; readonly draft: EventDraft; readonly matchMetadata: EventMatchMetadata; readonly semanticLifecycle?: SemanticEventMetadata }
  | { readonly action: "revise_existing"; readonly target: SuggestionRecord; readonly draft: EventDraft; readonly matchMetadata: EventMatchMetadata; readonly semanticLifecycle?: SemanticEventMetadata }
  | { readonly action: "create_new"; readonly draft: EventDraft; readonly matchMetadata: EventMatchMetadata; readonly semanticLifecycle?: SemanticEventMetadata };

export function haveSimilarTitles(titleA: string | null, titleB: string | null): boolean {
  const level = assessTitleSimilarity(titleA, titleB).level;
  return level === "exact" || level === "strong";
}

function getCanonicalStartMs(draft: EventDraft): number | null {
  if (draft.startISO === null) return null;
  try { return Date.parse(normalizeToCanonicalUtcInstant(draft.startISO)); } catch { return null; }
}

export function areSameEventSlot(a: EventDraft, b: EventDraft): boolean {
  const msA = getCanonicalStartMs(a), msB = getCanonicalStartMs(b);
  const sameTime = msA !== null && msB !== null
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

export function consolidateAutomaticDraft(params: {
  readonly incomingDraft: EventDraft; readonly existingChatRecords: readonly SuggestionRecord[]; readonly focusTexts: readonly string[];
  readonly chatId?: string | null; readonly modelConfidence?: number | null; readonly modelIntentAction?: ExtractionIntentAction;
  readonly modelSemanticState?: SemanticEventState; readonly nowMs?: number;
}): ConsolidationDecision {
  const { incomingDraft, existingChatRecords, focusTexts, chatId = null, modelConfidence = null, modelIntentAction, modelSemanticState, nowMs = Date.now() } = params;
  const intent = analyzeModificationIntent(focusTexts);
  const sem = classifyConversationSemantics({
    focusTexts, draftStatus: incomingDraft.status, modelIntentAction, modelSemanticState,
    modificationKind: intent.kind, modificationActionable: intent.actionable, negated: intent.negated, hypothetical: intent.hypothetical, questionOrTentative: intent.questionOrTentative
  });
  if (sem.intentAction === "CANCEL") {
    const cancel = detectCancelSavedEvent({ existingChatRecords, focusTexts, incomingTitle: incomingDraft.title, chatId, modelConfidence, forceActionable: true, nowMs });
    if (cancel?.kind === "unique") return { action: "cancel_saved_event", targetEvent: cancel.targetEvent, draft: cancel.draft, matchMetadata: cancel.matchMetadata, semanticLifecycle: cancel.semanticLifecycle };
    if (cancel?.kind === "ambiguous") return { action: "ambiguous_cancel_saved_event", candidateTargets: cancel.candidateTargets, draft: cancel.draft, matchMetadata: cancel.matchMetadata, semanticLifecycle: cancel.semanticLifecycle };
  }
  if ((intent.kind === "cancel" && !intent.actionable) || (intent.negated && sem.intentAction === "NO_ACTION")) return { action: "drop_saved_repeat" };
  const saved = collectActiveSavedLatest(existingChatRecords, chatId);
  if (saved.some((rec) => rec.draft !== null && areSameEventSlot(rec.draft, incomingDraft))) return { action: "drop_saved_repeat" };

  const active = existingChatRecords.filter((r) => (chatId == null || r.chatId === chatId) && r.state === "Suggested" && r.draft !== null).sort((a, b) => b.updatedAt - a.updatedAt);
  const matchingActive = active.filter((rec) => rec.draft !== null && areRefiningSameEvent(rec.draft, incomingDraft, focusTexts));

  if (sem.semanticState === "Tentative") {
    const tentDraft: EventDraft = { ...(intent.hypothetical || intent.questionOrTentative ? attachNote(incomingDraft, TENTATIVE_CHANGE_NOTE) : incomingDraft), status: "ambiguous" };
    if (matchingActive.length === 1) {
      const target = matchingActive[0]!;
      return { action: "revise_existing", target, draft: tentDraft, matchMetadata: { resolution: "unique_target", ruleEvidenceScore: 0.7, modelConfidence, signals: ["revise_tentative_draft"] }, semanticLifecycle: appendSemanticTransition(target.semanticLifecycle, { to: "Tentative", action: "CREATE", speechAct: sem.speechAct, evidenceSnippet: tentDraft.sourceSnippet, reason: sem.reason, at: nowMs }) };
    }
    return { action: "create_new", draft: tentDraft, matchMetadata: { resolution: "new_event", ruleEvidenceScore: 0, modelConfidence, signals: [sem.reason] }, semanticLifecycle: appendSemanticTransition(undefined, { to: "Tentative", action: "CREATE", speechAct: sem.speechAct, evidenceSnippet: tentDraft.sourceSnippet, reason: sem.reason, at: nowMs }) };
  }

  if (sem.semanticState === "Rescheduled") {
    const effIntent = intent.kind === "reschedule" ? intent : { ...intent, kind: "reschedule" as const, actionable: true };
    const scored = saved.map((rec) => scoreSavedEventCandidate({ rec, target: buildSavedTarget(rec, "update") ?? { calendarEventId: "a0000", previousTitle: rec.draft?.title ?? "Event", previousStartISO: rec.draft?.startISO ?? "2026-01-01T00:00:00Z", previousEndISO: rec.draft?.endISO ?? "2026-01-01T01:00:00Z", previousLocation: rec.draft?.location ?? null, mode: "update" }, mode: "update", currentChatId: chatId, incomingDraft, focusTexts, intent: effIntent }));
    const res = resolveSavedCandidates(scored, saved.length, modelConfidence);
    if (res?.kind === "unique") {
      const updatedDraft = attachNote(incomingDraft, RESCHEDULE_AFTER_SAVED_NOTE);
      const semanticLifecycle = appendSemanticTransition(res.winner.record.semanticLifecycle, { to: "Rescheduled", action: "UPDATE", speechAct: sem.speechAct, evidenceSnippet: updatedDraft.sourceSnippet, reason: sem.reason, at: nowMs });
      return res.winner.record.state === "Saved" && res.winner.record.calendarEventId !== null
        ? { action: "update_saved_event", targetEvent: res.winner.target, draft: updatedDraft, matchMetadata: res.meta, semanticLifecycle }
        : { action: "create_new_reschedule_warning", draft: updatedDraft, matchMetadata: res.meta, semanticLifecycle };
    }
    if (res?.kind === "ambiguous") {
      const savedTargets = res.candidates.filter((c) => c.record.state === "Saved" && c.record.calendarEventId !== null).map((c) => c.target);
      if (savedTargets.length >= 2) {
        const updatedDraft = attachNote(incomingDraft, AMBIGUOUS_TARGET_NOTE);
        return { action: "ambiguous_update_saved_event", candidateTargets: savedTargets, draft: updatedDraft, matchMetadata: res.meta, semanticLifecycle: appendSemanticTransition(undefined, { to: "Rescheduled", action: "UPDATE", speechAct: sem.speechAct, evidenceSnippet: updatedDraft.sourceSnippet, reason: sem.reason, at: nowMs }) };
      }
    }
  }

  const nextState: SemanticEventState = sem.semanticState ?? "Confirmed";
  if (matchingActive.length === 1) {
    const target = matchingActive[0]!;
    return { action: "revise_existing", target, draft: incomingDraft, matchMetadata: { resolution: "unique_target", ruleEvidenceScore: 0.7, modelConfidence, signals: ["revise_unsaved_draft"] }, semanticLifecycle: appendSemanticTransition(target.semanticLifecycle, { to: nextState, action: sem.intentAction, speechAct: sem.speechAct, evidenceSnippet: incomingDraft.sourceSnippet, reason: sem.reason, at: nowMs }) };
  }
  return { action: "create_new", draft: incomingDraft, matchMetadata: { resolution: "new_event", ruleEvidenceScore: 0, modelConfidence, signals: ["no_matching_saved_event"] }, semanticLifecycle: appendSemanticTransition(undefined, { to: nextState, action: sem.intentAction, speechAct: sem.speechAct, evidenceSnippet: incomingDraft.sourceSnippet, reason: sem.reason, at: nowMs }) };
}

export function resolveExtractionConsolidation(params: {
  readonly origin: ExtractionSource; readonly chatId: string | null; readonly incomingDraft: EventDraft | null;
  readonly modelConfidence: number | null; readonly existingChatRecords: readonly SuggestionRecord[]; readonly focusTexts: readonly string[];
  readonly modelIntentAction?: ExtractionIntentAction; readonly modelSemanticState?: SemanticEventState; readonly nowMs?: number;
}): ConsolidationDecision {
  const { origin, chatId, incomingDraft, modelConfidence, existingChatRecords, focusTexts, modelIntentAction, modelSemanticState, nowMs = Date.now() } = params;
  if (incomingDraft === null) {
    if (origin === "automatic" && chatId !== null) {
      const intent = analyzeModificationIntent(focusTexts);
      const sem = classifyConversationSemantics({ focusTexts, draftStatus: "not_found", modelIntentAction, modelSemanticState, modificationKind: intent.kind, modificationActionable: intent.actionable, negated: intent.negated, hypothetical: intent.hypothetical, questionOrTentative: intent.questionOrTentative });
      if (sem.intentAction === "CANCEL") {
        const cancel = detectCancelSavedEvent({ existingChatRecords, focusTexts, chatId, modelConfidence: null, forceActionable: true, nowMs });
        if (cancel?.kind === "unique") return { action: "cancel_saved_event", targetEvent: cancel.targetEvent, draft: cancel.draft, matchMetadata: cancel.matchMetadata, semanticLifecycle: cancel.semanticLifecycle };
        if (cancel?.kind === "ambiguous") return { action: "ambiguous_cancel_saved_event", candidateTargets: cancel.candidateTargets, draft: cancel.draft, matchMetadata: cancel.matchMetadata, semanticLifecycle: cancel.semanticLifecycle };
      }
    }
    return { action: "drop_saved_repeat" };
  }
  return origin === "automatic" && chatId !== null
    ? consolidateAutomaticDraft({ incomingDraft, existingChatRecords, focusTexts, chatId, modelConfidence, modelIntentAction, modelSemanticState, nowMs })
    : { action: "create_new", draft: incomingDraft, matchMetadata: { resolution: "new_event", ruleEvidenceScore: 0, modelConfidence, signals: ["non_automatic_source"] }, semanticLifecycle: appendSemanticTransition(undefined, { to: modelSemanticState ?? (incomingDraft.status === "ambiguous" ? "Tentative" : "Confirmed"), action: modelIntentAction ?? "CREATE", speechAct: "proposal", evidenceSnippet: incomingDraft.sourceSnippet, reason: "direct_extraction", at: nowMs }) };
}

export function toSavedEventDraft(existing: EventDraft | null, complete: CompleteEventDraft): EventDraft {
  return { status: "found", title: complete.title, startISO: complete.startISO, endISO: complete.endISO, location: complete.location, partialTemporal: { knownDateISO: complete.startISO.slice(0, 10), knownTime24h: complete.startISO.slice(11, 16), meridiemHint: Number(complete.startISO.slice(11, 13)) < 12 ? "am" : "pm" }, missingFields: [], ambiguityNote: existing?.ambiguityNote ?? null, sourceSnippet: complete.sourceSnippet };
}

export function reviseSuggestedRecord(
  target: SuggestionRecord, patch: { readonly draft: EventDraft; readonly confidence: number | null; readonly fingerprint: string; readonly matchMetadata?: EventMatchMetadata; readonly semanticLifecycle?: SemanticEventMetadata }, nowMs: number
): SuggestionRecord {
  if (target.state !== "Suggested") throw new Error("Only Suggested records can be revised");
  return SuggestionRecordSchema.parse({ ...target, draftRevision: target.draftRevision + 1, draft: patch.draft, confidence: patch.confidence, fingerprint: patch.fingerprint, ...(patch.matchMetadata !== undefined ? { matchMetadata: patch.matchMetadata } : {}), ...(patch.semanticLifecycle !== undefined ? { semanticLifecycle: patch.semanticLifecycle } : {}), updatedAt: nowMs });
}
