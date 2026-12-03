import { describe, expect, it } from "vitest";
import {
  CalendarWriteFailureMetaSchema,
  SuggestionRecordSchema,
  assertConfirmationAuthorized,
  isLegalSuggestionTransition,
  transitionSuggestionRecord,
  type CalendarWriteFailureMeta,
  type SuggestionRecord
} from "../src/domain/lifecycle.js";

function makeDetectedRecord(): SuggestionRecord {
  return {
    suggestionId: "sug-001",
    fingerprint: "fp-synthetic-001",
    origin: "automatic",
    tabId: 42,
    chatId: "chat-team-alpha",
    draftRevision: 0,
    state: "Detected",
    confidence: null,
    draft: null,
    failure: null,
    calendarEventId: null,
    htmlLink: null,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000
  };
}

function makeWriteFailure(overrides: Partial<CalendarWriteFailureMeta> = {}): CalendarWriteFailureMeta {
  return {
    kind: "calendar_write",
    code: "AUTH_REQUIRED",
    retryable: true,
    writeOutcome: "not_dispatched",
    calendarEventId: null,
    fallbackTemplateUrl: null,
    failedAt: 1_700_000_002_000,
    ...overrides
  };
}

const VALID_DRAFT = {
  status: "found" as const,
  title: "Họp sprint",
  startISO: "2026-12-04T07:00:00+07:00",
  endISO: "2026-12-04T08:00:00+07:00",
  location: null,
  partialTemporal: { knownDateISO: "2026-12-04", knownTime24h: "07:00", meridiemHint: "am" as const },
  missingFields: [],
  ambiguityNote: null,
  sourceSnippet: "mai 7h họp sprint"
};

describe("domain 7-state suggestion lifecycle FSM", () => {
  it("walks legal transitions and separates extraction vs calendar write failures", () => {
    const extracting = transitionSuggestionRecord(makeDetectedRecord(), "Extracting", {}, 1_700_000_001_000);
    const failedExtract = transitionSuggestionRecord(
      extracting,
      "Failed",
      { failure: { kind: "extraction", code: "TIMEOUT", retryable: true, attemptsUsed: 2, failedAt: 1_700_000_002_000 } },
      1_700_000_002_000
    );
    expect(() => transitionSuggestionRecord(failedExtract, "Saving", {}, 1_700_000_003_000)).toThrow(
      "ERR_ILLEGAL_TRANSITION"
    );

    const retryExtract = transitionSuggestionRecord(failedExtract, "Extracting", {}, 1_700_000_003_000);
    expect(() => transitionSuggestionRecord(retryExtract, "Suggested", {}, 1_700_000_004_000)).toThrow(
      "ERR_MISSING_DRAFT"
    );
    const suggested = transitionSuggestionRecord(
      retryExtract,
      "Suggested",
      { confidence: 0.9, incrementRevision: true, draft: VALID_DRAFT },
      1_700_000_004_000
    );
    expect(suggested.draftRevision).toBe(1);

    const saving = transitionSuggestionRecord(
      suggested,
      "Saving",
      { calendarEventId: "a0010123456789abcdefghijk" },
      1_700_000_005_000
    );
    const failedWrite = transitionSuggestionRecord(
      saving,
      "Failed",
      {
        failure: makeWriteFailure({
          code: "NETWORK_LOST",
          writeOutcome: "unknown_external_outcome",
          calendarEventId: "a0010123456789abcdefghijk",
          fallbackTemplateUrl: "https://calendar.google.com/calendar/render?action=TEMPLATE",
          failedAt: 1_700_000_006_000
        })
      },
      1_700_000_006_000
    );
    expect(() => transitionSuggestionRecord(failedWrite, "Extracting", {}, 1_700_000_007_000)).toThrow(
      "ERR_ILLEGAL_TRANSITION"
    );

    const retrySaving = transitionSuggestionRecord(failedWrite, "Saving", {}, 1_700_000_007_000);
    const saved = transitionSuggestionRecord(
      retrySaving,
      "Saved",
      { htmlLink: "https://www.google.com/calendar/event?eid=synthetic" },
      1_700_000_008_000
    );
    expect(saved.state).toBe("Saved");
    expect(isLegalSuggestionTransition("Saved", "Saving")).toBe(false);
  });

  it("rejects illegal transitions, phase-mismatched/non-retryable failures, terminal replays, and unsafe URLs", () => {
    const detected = makeDetectedRecord();
    expect(() => transitionSuggestionRecord(detected, "Saving", {}, 1_700_000_001_000)).toThrow("ERR_ILLEGAL_TRANSITION");
    const dismissed = transitionSuggestionRecord(detected, "Dismissed", {}, 1_700_000_001_000);
    expect(() => transitionSuggestionRecord(dismissed, "Extracting", {}, 1_700_000_002_000)).toThrow("ERR_TERMINAL_STATE_REPLAY");

    const nonRetryableExtract: SuggestionRecord = {
      ...detected,
      state: "Failed",
      failure: { kind: "extraction", code: "CANCELLED_BY_WIPE", retryable: false, attemptsUsed: 1, failedAt: 1_700_000_002_000 }
    };
    expect(() => transitionSuggestionRecord(nonRetryableExtract, "Extracting", {}, 1_700_000_003_000)).toThrow("ERR_NON_RETRYABLE_FAILURE");

    const nonRetryableWrite: SuggestionRecord = {
      ...detected,
      state: "Failed",
      failure: makeWriteFailure({
        code: "EVENT_PREVIOUSLY_CANCELLED",
        retryable: false,
        writeOutcome: "confirmed_not_created",
        calendarEventId: "a0010123456789abcdefghijk"
      })
    };
    expect(() => transitionSuggestionRecord(nonRetryableWrite, "Saving", {}, 1_700_000_003_000)).toThrow("ERR_NON_RETRYABLE_FAILURE");
    expect(() =>
      assertConfirmationAuthorized(nonRetryableWrite, { origin: "automatic", tabId: 42, chatId: "chat-team-alpha", draftRevision: 0 })
    ).toThrow("ERR_CONFIRMATION_STATE_INVALID");

    // Accepts URLSearchParams-encoded Calendar Template URLs with %2F while rejecting unsafe schemes.
    expect(
      CalendarWriteFailureMetaSchema.safeParse(
        makeWriteFailure({
          fallbackTemplateUrl:
            "https://calendar.google.com/calendar/render?action=TEMPLATE&text=H%E1%BB%8Dp+15%2F12&dates=20261215T000000Z%2F20261215T010000Z"
        })
      ).success
    ).toBe(true);
    expect(CalendarWriteFailureMetaSchema.safeParse(makeWriteFailure({ fallbackTemplateUrl: "javascript:alert(1)" })).success).toBe(false);
    expect(SuggestionRecordSchema.safeParse({ ...detected, htmlLink: "data:text/html,<script>1</script>" }).success).toBe(false);

    // Enforces phase-matched failure kinds on Extracting -> Failed and Saving -> Failed.
    const extracting = transitionSuggestionRecord(detected, "Extracting", {}, 1_700_000_001_000);
    expect(() => transitionSuggestionRecord(extracting, "Failed", { failure: makeWriteFailure() }, 1_700_000_002_000)).toThrow(
      "ERR_FAILURE_KIND_MISMATCH"
    );
    const saving: SuggestionRecord = { ...detected, state: "Saving", draft: VALID_DRAFT, draftRevision: 1 };
    expect(() =>
      transitionSuggestionRecord(
        saving,
        "Failed",
        { failure: { kind: "extraction", code: "TIMEOUT", retryable: true, attemptsUsed: 1, failedAt: 1_700_000_002_000 } },
        1_700_000_002_000
      )
    ).toThrow("ERR_FAILURE_KIND_MISMATCH");
  });

  it("enforces confirmation binding fail-closed against replay, stale revision, cross-tab, and null bindings", () => {
    const suggested: SuggestionRecord = { ...makeDetectedRecord(), state: "Suggested", draftRevision: 2, draft: VALID_DRAFT };
    const validCtx = { origin: "automatic" as const, tabId: 42, chatId: "chat-team-alpha", draftRevision: 2 };

    expect(() => assertConfirmationAuthorized(suggested, validCtx)).not.toThrow();
    expect(() => assertConfirmationAuthorized(suggested, { ...validCtx, draftRevision: 1 })).toThrow("ERR_STALE_DRAFT_REVISION");
    expect(() => assertConfirmationAuthorized(suggested, { ...validCtx, tabId: 99 })).toThrow("ERR_CROSS_TAB_WRITE_FORBIDDEN");
    expect(() => assertConfirmationAuthorized({ ...suggested, state: "Saved" }, validCtx)).toThrow("ERR_TERMINAL_STATE_REPLAY");
    expect(() =>
      assertConfirmationAuthorized(
        { ...suggested, tabId: null, chatId: null },
        { origin: "automatic", tabId: null, chatId: null, draftRevision: 2 }
      )
    ).toThrow("ERR_CROSS_TAB_WRITE_FORBIDDEN");
  });
});
