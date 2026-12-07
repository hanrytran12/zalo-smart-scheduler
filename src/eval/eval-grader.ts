import { resolveExtractionConsolidation } from "../background/extraction-consolidator.js";
import { SuggestionRecordSchema, type SuggestionRecord } from "../domain/lifecycle.js";
import type { EventDraft } from "../domain/schemas.js";
import type { ExtractionIntentAction, SemanticEventState } from "../domain/semantic-lifecycle.js";
import { computeDurationMinutes } from "../domain/temporal.js";
import type { ExpectedResolutionAction, GoldenCase } from "./eval-schema.js";

export interface FieldCheckResult {
  readonly dateTimeChecked: boolean;
  readonly dateTimeMatched: boolean;
  readonly fieldChecksTotal: number;
  readonly fieldChecksPassed: number;
}

export interface ResolutionCheckResult {
  readonly checked: boolean;
  readonly matched: boolean;
  readonly actualResolution?: ExpectedResolutionAction;
}

export function buildPriorRecords(c: GoldenCase, chatId: string): SuggestionRecord[] {
  return (c.priorEvents ?? []).map((p, idx) =>
    SuggestionRecordSchema.parse({
      suggestionId: `${c.id}-prior-${idx}`,
      fingerprint: `fp-${c.id}-prior-${idx}`,
      origin: "automatic",
      tabId: 1,
      chatId,
      draftRevision: 0,
      state: p.state,
      confidence: 0.9,
      draft: {
        status: "found",
        title: p.title,
        startISO: p.startISO,
        endISO: p.endISO,
        location: p.location ?? null,
        partialTemporal: {
          knownDateISO: p.startISO.slice(0, 10),
          knownTime24h: p.startISO.slice(11, 16),
          meridiemHint: Number(p.startISO.slice(11, 13)) < 12 ? "am" : "pm"
        },
        missingFields: [],
        ambiguityNote: null,
        sourceSnippet: p.sourceSnippet ?? p.title
      },
      failure: null,
      calendarEventId: p.calendarEventId,
      htmlLink: p.calendarEventId ? `https://calendar.google.com/calendar/event?eid=${p.calendarEventId}` : null,
      createdAt: 1_700_000_000_000 + idx * 100,
      updatedAt: 1_700_000_000_000 + idx * 100
    })
  );
}

export function verifyDraftFields(
  c: GoldenCase,
  draft: EventDraft | null,
  activeStatus: boolean,
  reasons: string[]
): FieldCheckResult {
  let total = 0;
  let passed = 0;
  const check = (cond: boolean, msg: string): void => {
    total += 1;
    if (cond) passed += 1;
    else reasons.push(msg);
  };
  const dateOk = draft?.startISO?.slice(0, 10) === c.expectedDate;
  const timeOk = draft?.startISO?.slice(11, 16) === c.expectedStartTime;
  const durVal = draft?.startISO && draft?.endISO ? computeDurationMinutes(draft.startISO, draft.endISO) : null;
  const durOk = durVal === c.expectedDurationMin;

  if (c.expectedDate !== undefined) check(activeStatus && dateOk, `date != ${c.expectedDate}`);
  if (c.expectedStartTime !== undefined) check(activeStatus && timeOk, `startTime != ${c.expectedStartTime}`);
  if (c.expectedDurationMin !== undefined) check(activeStatus && durOk, `duration ${String(durVal)} != ${c.expectedDurationMin}`);
  if (c.expectedTitleContains !== undefined) {
    check(activeStatus && Boolean(draft?.title?.toLowerCase().includes(c.expectedTitleContains.toLowerCase())), `title missing "${c.expectedTitleContains}"`);
  }
  if (c.expectedLocationContains !== undefined) {
    check(activeStatus && Boolean(draft?.location?.toLowerCase().includes(c.expectedLocationContains.toLowerCase())), `location missing "${c.expectedLocationContains}"`);
  }
  if (c.expectedKnownDate !== undefined) check(activeStatus && draft?.partialTemporal.knownDateISO === c.expectedKnownDate, `knownDate != ${c.expectedKnownDate}`);
  if (c.expectedKnownTime !== undefined) check(activeStatus && draft?.partialTemporal.knownTime24h === c.expectedKnownTime, `knownTime != ${c.expectedKnownTime}`);
  if (c.expectedMissing !== undefined) check(activeStatus && draft !== null && c.expectedMissing.every((m) => draft.missingFields.includes(m)), "missing expected ambiguous field");

  const dateTimeChecked = c.expectedDate !== undefined && c.expectedStartTime !== undefined;
  const dateTimeMatched = dateTimeChecked && activeStatus && dateOk && timeOk && (c.expectedDurationMin === undefined || durOk);
  return { dateTimeChecked, dateTimeMatched, fieldChecksTotal: total, fieldChecksPassed: passed };
}

export function gradeCaseResolution(params: {
  readonly c: GoldenCase;
  readonly chatId: string;
  readonly shouldExtract: boolean;
  readonly incomingDraft: EventDraft | null;
  readonly modelConfidence: number | null;
  readonly modelIntentAction?: ExtractionIntentAction;
  readonly modelSemanticState?: SemanticEventState;
  readonly focusTexts: readonly string[];
  readonly reasons: string[];
}): ResolutionCheckResult {
  const { c, chatId, shouldExtract, incomingDraft, modelConfidence, modelIntentAction, modelSemanticState, focusTexts, reasons } = params;
  if (c.expectedResolution === undefined) return { checked: false, matched: true };
  if (!shouldExtract) {
    const skipOk = c.expectedResolution === "drop_saved_repeat";
    if (!skipOk) reasons.push(`prefilter skipped before ${c.expectedResolution}`);
    return { checked: true, matched: skipOk, actualResolution: "drop_saved_repeat" };
  }
  const decision = resolveExtractionConsolidation({
    origin: c.source,
    chatId,
    incomingDraft,
    modelConfidence,
    ...(modelIntentAction !== undefined ? { modelIntentAction } : {}),
    ...(modelSemanticState !== undefined ? { modelSemanticState } : {}),
    existingChatRecords: buildPriorRecords(c, chatId),
    focusTexts
  });
  let matched = decision.action === c.expectedResolution;
  if (!matched) reasons.push(`resolution ${decision.action} != ${c.expectedResolution}`);
  if (c.expectedTargetEventId !== undefined) {
    const targetOk =
      ((decision.action === "update_saved_event" || decision.action === "cancel_saved_event") &&
        decision.targetEvent.calendarEventId === c.expectedTargetEventId) ||
      (decision.action === "revise_existing" && decision.target.suggestionId === c.expectedTargetEventId);
    if (!targetOk) {
      matched = false;
      reasons.push(`targetEventId != ${c.expectedTargetEventId}`);
    }
  }
  return { checked: true, matched, actualResolution: decision.action };
}
