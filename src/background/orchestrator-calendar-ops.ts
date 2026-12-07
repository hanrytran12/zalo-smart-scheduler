import type { GoogleCalendarClient } from "../calendar/calendar-client.js";
import type { ContentCalendarSaveReply } from "../content/content-controller.js";
import { resolveAuthorizedEventTarget } from "../domain/event-match.js";
import { transitionSuggestionRecord, type SuggestionRecord } from "../domain/lifecycle.js";
import type { ExtensionRequest, ExtensionResponse } from "../domain/messages.js";
import { StorageIsolationError } from "../domain/storage-barrier.js";
import { toSavedEventDraft } from "./extraction-consolidator.js";
import type { ServiceWorkerRuntimeStore } from "./runtime-store.js";
import type { ClassifiedSender } from "./sender-guard.js";

export interface OrchestratorCalendarOpsDeps {
  readonly store: ServiceWorkerRuntimeStore;
  readonly calendarClient: GoogleCalendarClient;
  readonly nowMs: () => number;
  readonly awaitBootReconcile: () => Promise<unknown>;
}

async function claimForCalendarMutation(
  deps: OrchestratorCalendarOpsDeps,
  op: string,
  req: { readonly suggestionId: string; readonly draftRevision: number; readonly expectedChatId: string | null },
  sender: ClassifiedSender,
  targetSpec?: { readonly requiredMode: "update" | "cancel"; readonly targetCalendarEventId?: string }
): Promise<{ readonly ok: true; readonly startGeneration: number; readonly savingRecord: SuggestionRecord } | { readonly ok: false; readonly response: ExtensionResponse<ContentCalendarSaveReply> }> {
  try { await deps.store.ensureBarrierReady(op); }
  catch (err) {
    return {
      ok: false,
      response: err instanceof StorageIsolationError
        ? { ok: false, error: { code: "STORAGE_ISOLATION_UNAVAILABLE", message: "Storage barrier unavailable", retryable: true } }
        : { ok: false, error: { code: "INTERNAL_ERROR", message: "Unexpected runtime storage error", retryable: false } }
    };
  }
  await deps.awaitBootReconcile();
  const claimed = await deps.store.claimSuggestionForSaving(req.suggestionId, sender.kind, sender.tabId, req.expectedChatId, req.draftRevision, targetSpec);
  if (!claimed.ok) return { ok: false, response: { ok: false, error: { code: claimed.code, message: claimed.message, retryable: false } } };
  return { ok: true, startGeneration: claimed.startGeneration, savingRecord: claimed.savingRecord };
}

export async function executeOrchestratedSaveOrUpdate(
  deps: OrchestratorCalendarOpsDeps,
  req: Extract<ExtensionRequest, { readonly type: "CREATE_CALENDAR_EVENT" }>,
  sender: ClassifiedSender
): Promise<ExtensionResponse<ContentCalendarSaveReply>> {
  const targetSpec = req.saveMode === "update_existing"
    ? { requiredMode: "update" as const, ...(req.targetCalendarEventId !== undefined ? { targetCalendarEventId: req.targetCalendarEventId } : {}) }
    : undefined;
  const claim = await claimForCalendarMutation(deps, "create-calendar-event", req, sender, targetSpec);
  if (!claim.ok) return claim.response;
  const { startGeneration, savingRecord } = claim;

  const updateTarget = req.saveMode === "update_existing"
    ? resolveAuthorizedEventTarget(savingRecord, "update", req.targetCalendarEventId)
    : null;
  if (req.saveMode === "update_existing" && updateTarget === null) {
    const failed = transitionSuggestionRecord(savingRecord, "Failed", {
      failure: { kind: "calendar_write", code: "EVENT_ID_COLLISION", retryable: false, writeOutcome: "not_dispatched", calendarEventId: null, fallbackTemplateUrl: null, failedAt: deps.nowMs() }
    }, deps.nowMs());
    await deps.store.commitSuggestionIfGenerationMatches(startGeneration, failed);
    return { ok: false, error: { code: "CONFLICT_OR_STALE", message: "Suggestion is not bound to an authorized updatable event", retryable: false } };
  }

  const write = updateTarget !== null
    ? await deps.calendarClient.updateExistingEvent({
        suggestionId: savingRecord.suggestionId, fingerprint: savingRecord.fingerprint, calendarEventId: updateTarget.calendarEventId, draft: req.draft,
        expectedPrevious: { previousTitle: updateTarget.previousTitle, previousStartISO: updateTarget.previousStartISO, previousEndISO: updateTarget.previousEndISO }
      })
    : await deps.calendarClient.createEventIdempotent({ suggestionId: savingRecord.suggestionId, fingerprint: savingRecord.fingerprint, draft: req.draft });

  if (write.ok) {
    const savedDraft = toSavedEventDraft(savingRecord.draft, req.draft);
    const saved = transitionSuggestionRecord(savingRecord, "Saved", { draft: savedDraft, calendarEventId: write.calendarEventId, htmlLink: write.htmlLink, ...(updateTarget !== null ? { targetEvent: updateTarget } : {}) }, deps.nowMs());
    const committed = await deps.store.commitSuggestionIfGenerationMatches(startGeneration, saved);
    if (committed.committed) await deps.store.recordMessageDedupeIfGenerationMatches(startGeneration, savingRecord.fingerprint, "saved");
    return { ok: true, data: { saved: true, calendarEventId: write.calendarEventId, htmlLink: write.htmlLink, fallbackTemplateUrl: null, errorMessage: null } };
  }
  await deps.store.commitSuggestionIfGenerationMatches(startGeneration, transitionSuggestionRecord(savingRecord, "Failed", { failure: write.error, calendarEventId: write.error.calendarEventId }, deps.nowMs()));
  return { ok: true, data: { saved: false, calendarEventId: write.error.calendarEventId ?? undefined, htmlLink: null, fallbackTemplateUrl: write.error.fallbackTemplateUrl, errorMessage: write.message } };
}

export async function executeOrchestratedDelete(
  deps: OrchestratorCalendarOpsDeps,
  req: Extract<ExtensionRequest, { readonly type: "DELETE_CALENDAR_EVENT" }>,
  sender: ClassifiedSender
): Promise<ExtensionResponse<ContentCalendarSaveReply>> {
  const claim = await claimForCalendarMutation(deps, "delete-calendar-event", req, sender, {
    requiredMode: "cancel", ...(req.targetCalendarEventId !== undefined ? { targetCalendarEventId: req.targetCalendarEventId } : {})
  });
  if (!claim.ok) return claim.response;
  const { startGeneration, savingRecord } = claim;

  const target = resolveAuthorizedEventTarget(savingRecord, "cancel", req.targetCalendarEventId);
  if (target === null) {
    const failed = transitionSuggestionRecord(savingRecord, "Failed", {
      failure: { kind: "calendar_write", code: "EVENT_ID_COLLISION", retryable: false, writeOutcome: "not_dispatched", calendarEventId: null, fallbackTemplateUrl: null, failedAt: deps.nowMs() }
    }, deps.nowMs());
    await deps.store.commitSuggestionIfGenerationMatches(startGeneration, failed);
    return { ok: false, error: { code: "CONFLICT_OR_STALE", message: "Suggestion is not bound to an authorized deletable event", retryable: false } };
  }

  const del = await deps.calendarClient.deleteExistingEvent({
    calendarEventId: target.calendarEventId,
    expectedPrevious: { previousTitle: target.previousTitle, previousStartISO: target.previousStartISO, previousEndISO: target.previousEndISO }
  });
  if (del.ok) {
    const saved = transitionSuggestionRecord(savingRecord, "Saved", { calendarEventId: target.calendarEventId, targetEvent: target }, deps.nowMs());
    const committed = await deps.store.commitSuggestionIfGenerationMatches(startGeneration, saved);
    if (committed.committed) await deps.store.recordMessageDedupeIfGenerationMatches(startGeneration, savingRecord.fingerprint, "saved");
    return { ok: true, data: { saved: true, deleted: true, calendarEventId: target.calendarEventId, htmlLink: null, fallbackTemplateUrl: null, errorMessage: null } };
  }
  await deps.store.commitSuggestionIfGenerationMatches(startGeneration, transitionSuggestionRecord(savingRecord, "Failed", { failure: del.error, calendarEventId: target.calendarEventId }, deps.nowMs()));
  return { ok: true, data: { saved: false, deleted: false, calendarEventId: target.calendarEventId, htmlLink: null, fallbackTemplateUrl: null, errorMessage: del.message } };
}
