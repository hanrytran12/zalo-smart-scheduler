import type { EventMatchMetadata } from "../domain/event-match.js";
import type { SuggestionRecord } from "../domain/lifecycle.js";
import type { SavedEventTarget } from "../domain/schemas.js";
import { appendSemanticTransition } from "../domain/semantic-lifecycle.js";
import {
  analyzeModificationIntent, scoreSavedEventCandidate, type ScoredSavedCandidate
} from "./event-match-signals.js";

export const AMBIGUOUS_TARGET_NOTE = "Có nhiều lịch đã lưu khớp ngữ cảnh — vui lòng chọn đúng lịch trước khi thao tác.";

export function collectActiveSavedLatest(existingChatRecords: readonly SuggestionRecord[], chatId?: string | null): SuggestionRecord[] {
  const deletedIds = new Set(existingChatRecords.filter((r) => r.state === "Saved" && r.targetEvent?.mode === "cancel" && r.calendarEventId !== null).map((r) => r.calendarEventId!));
  const byCalId = new Map<string, SuggestionRecord>(), noCalId: SuggestionRecord[] = [];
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

export function buildSavedTarget(rec: SuggestionRecord, mode: "update" | "cancel"): SavedEventTarget | null {
  if (rec.calendarEventId === null || rec.draft === null || rec.draft.title === null || rec.draft.startISO === null || rec.draft.endISO === null) return null;
  return { calendarEventId: rec.calendarEventId, previousTitle: rec.draft.title, previousStartISO: rec.draft.startISO, previousEndISO: rec.draft.endISO, previousLocation: rec.draft.location, mode };
}

export type CandidateResolution =
  | { readonly kind: "unique"; readonly winner: ScoredSavedCandidate; readonly meta: EventMatchMetadata }
  | { readonly kind: "ambiguous"; readonly candidates: readonly ScoredSavedCandidate[]; readonly meta: EventMatchMetadata }
  | null;

export function resolveSavedCandidates(scored: readonly ScoredSavedCandidate[], allCount: number, modelConfidence: number | null): CandidateResolution {
  const eligible = scored.filter((c) => !c.titleConflict && c.score >= 0.25).sort((a, b) => (b.score - a.score) || (b.record.updatedAt - a.record.updatedAt));
  if (eligible.length === 0) return null;
  const top1 = eligible[0]!;
  if (eligible.length === 1) {
    const hasTopicOrTime = top1.signals.some((s) => s !== "explicit_modification_cue" && s !== "focus_temporal_cue");
    const ok = top1.score >= 0.48 || (allCount === 1 && top1.score >= 0.35 && top1.signals.includes("explicit_modification_cue") && hasTopicOrTime);
    return ok ? { kind: "unique", winner: top1, meta: { resolution: "unique_target", ruleEvidenceScore: top1.score, modelConfidence, signals: top1.signals.slice(0, 12) } } : null;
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
  readonly forceActionable?: boolean; readonly nowMs?: number;
}) {
  const intent = analyzeModificationIntent(params.focusTexts);
  if (intent.negated || intent.hypothetical || intent.questionOrTentative) return null;
  if (!params.forceActionable && (intent.kind !== "cancel" || !intent.actionable)) return null;
  const effIntent = params.forceActionable && intent.kind !== "cancel" ? { ...intent, kind: "cancel" as const, actionable: true } : intent;
  const savedList = collectActiveSavedLatest(params.existingChatRecords, params.chatId).filter((r) => r.state === "Saved");
  const scored: ScoredSavedCandidate[] = [];
  for (const rec of savedList) {
    const target = buildSavedTarget(rec, "cancel");
    if (target !== null) scored.push(scoreSavedEventCandidate({ rec, target, mode: "cancel", currentChatId: params.chatId ?? null, incomingDraft: null, focusTexts: params.focusTexts, intent: effIntent }));
  }
  const res = resolveSavedCandidates(scored, savedList.length, params.modelConfidence ?? null);
  if (res === null) return null;
  const fallbackSnippet = res.kind === "unique" ? res.winner.record.draft!.sourceSnippet : res.candidates[0]!.record.draft!.sourceSnippet;
  const snippet = (params.focusTexts.at(-1)?.trim() || fallbackSnippet).slice(0, 240);
  const at = params.nowMs ?? Date.now();
  if (res.kind === "unique") {
    const t = res.winner.target;
    return {
      kind: "unique" as const, targetEvent: t, matchMetadata: res.meta,
      semanticLifecycle: appendSemanticTransition(res.winner.record.semanticLifecycle, { to: "Cancelled", action: "CANCEL", speechAct: "cancellation", evidenceSnippet: snippet, reason: "explicit_cancellation", at }),
      draft: { status: "found" as const, title: t.previousTitle, startISO: t.previousStartISO, endISO: t.previousEndISO, location: t.previousLocation, partialTemporal: res.winner.record.draft!.partialTemporal, missingFields: [] as [], ambiguityNote: "Xác nhận xóa sự kiện đã lưu khỏi Google Calendar.", sourceSnippet: snippet }
    };
  }
  const first = res.candidates[0]!;
  return {
    kind: "ambiguous" as const, candidateTargets: res.candidates.map((c) => c.target), matchMetadata: res.meta,
    semanticLifecycle: appendSemanticTransition(undefined, { to: "Cancelled", action: "CANCEL", speechAct: "cancellation", evidenceSnippet: snippet, reason: "ambiguous_cancellation_target", at }),
    draft: { status: "found" as const, title: first.target.previousTitle, startISO: first.target.previousStartISO, endISO: first.target.previousEndISO, location: first.target.previousLocation, partialTemporal: first.record.draft!.partialTemporal, missingFields: [] as [], ambiguityNote: AMBIGUOUS_TARGET_NOTE, sourceSnippet: snippet }
  };
}
