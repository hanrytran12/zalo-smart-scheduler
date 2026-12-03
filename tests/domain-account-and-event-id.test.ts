import { describe, expect, it } from "vitest";
import {
  createWriteAccountScope,
  evaluateReconciliationEligibility,
  type AuthSessionRecord,
  type VerifiedAccountBinding
} from "../src/domain/account-binding.js";
import {
  CALENDAR_EVENT_ID_RE,
  buildDeterministicCalendarEventId,
  buildMessageFingerprint
} from "../src/domain/event-id.js";

const VERIFIED_ACCOUNT_A: VerifiedAccountBinding = {
  status: "verified",
  providerAccountId: "acct-synthetic-alpha",
  calendarId: "primary",
  boundAt: 1_700_000_000_000
};

const VERIFIED_ACCOUNT_B: VerifiedAccountBinding = {
  status: "verified",
  providerAccountId: "acct-synthetic-beta",
  calendarId: "primary",
  boundAt: 1_700_000_001_000
};

describe("domain deterministic canonical-UTC base32hex Calendar Event ID", () => {
  it("produces repeatable identical Event IDs for equivalent timezone offsets and prevents delimiter collisions", async () => {
    const baseInput = {
      accountBinding: VERIFIED_ACCOUNT_A,
      title: "  Họp   Nhóm  ",
      startISO: "2026-12-04T07:00:00+07:00",
      endISO: "2026-12-04T08:00:00+07:00",
      location: "Room A",
      sourceFingerprint: "fp-abc123"
    };
    const idPlus07 = await buildDeterministicCalendarEventId(baseInput);
    const idRepeat = await buildDeterministicCalendarEventId(baseInput);
    const idUtc = await buildDeterministicCalendarEventId({
      ...baseInput,
      title: "họp nhóm",
      startISO: "2026-12-04T00:00:00Z",
      endISO: "2026-12-04T01:00:00Z",
      location: "room a"
    });
    const idMinus05 = await buildDeterministicCalendarEventId({
      ...baseInput,
      title: "Họp nhóm",
      startISO: "2026-12-03T19:00:00-05:00",
      endISO: "2026-12-03T20:00:00-05:00"
    });

    expect(idRepeat).toBe(idPlus07);
    expect(idPlus07).toBe(idUtc);
    expect(idPlus07).toBe(idMinus05);
    expect(idPlus07).toMatch(CALENDAR_EVENT_ID_RE);
    expect(idPlus07).toHaveLength(52);

    const idPipe1 = await buildDeterministicCalendarEventId({ ...baseInput, title: "a|b", location: "c" });
    const idPipe2 = await buildDeterministicCalendarEventId({ ...baseInput, title: "a", location: "b|c" });
    expect(idPipe1).not.toBe(idPipe2);
  });

  it("changes Event ID across different accounts and refuses unverified AccountBinding", async () => {
    const idA = await buildDeterministicCalendarEventId({
      accountBinding: VERIFIED_ACCOUNT_A,
      title: "Review",
      startISO: "2026-12-04T07:00:00+07:00",
      endISO: "2026-12-04T08:00:00+07:00",
      location: null,
      sourceFingerprint: "fp-1"
    });
    const idB = await buildDeterministicCalendarEventId({
      accountBinding: VERIFIED_ACCOUNT_B,
      title: "Review",
      startISO: "2026-12-04T07:00:00+07:00",
      endISO: "2026-12-04T08:00:00+07:00",
      location: null,
      sourceFingerprint: "fp-1"
    });

    expect(idA).not.toBe(idB);
    await expect(
      buildDeterministicCalendarEventId({
        accountBinding: { status: "unverified", calendarId: "primary", reason: "empty_calendar_unverified" },
        title: "Review",
        startISO: "2026-12-04T07:00:00+07:00",
        endISO: "2026-12-04T08:00:00+07:00",
        location: null,
        sourceFingerprint: "fp-1"
      })
    ).rejects.toThrow("verified AccountBinding");
  });

  it("uses stable sourceMessageId when present and minute-bucket fallback otherwise", async () => {
    const fpStable1 = await buildMessageFingerprint({
      chatId: "chat-1",
      sourceMessageId: "msg-999",
      text: "mai 7h họp",
      timestampMs: 1_700_000_000_000
    });
    const fpStable2 = await buildMessageFingerprint({
      chatId: "chat-1",
      sourceMessageId: "msg-999",
      text: "edited text",
      timestampMs: 1_700_000_999_000
    });
    expect(fpStable1).toBe(fpStable2);

    const fpFallback = await buildMessageFingerprint({
      chatId: "chat-1",
      text: "mai 7h họp",
      timestampMs: 1_700_000_000_000
    });
    expect(fpFallback).not.toBe(fpStable1);
  });
});

describe("domain AccountBinding fail-closed reconciliation contracts", () => {
  it("allows reconciliation only when verified account, calendar, and authEpochId all match", () => {
    const sessionA1: AuthSessionRecord = {
      schemaVersion: "1.0.0",
      authEpochId: "epoch-1",
      binding: VERIFIED_ACCOUNT_A,
      updatedAt: 1_700_000_000_000
    };
    const writeScopeA1 = createWriteAccountScope(sessionA1);

    expect(evaluateReconciliationEligibility(writeScopeA1, sessionA1)).toEqual({ allowed: true });

    const sessionB: AuthSessionRecord = {
      schemaVersion: "1.0.0",
      authEpochId: "epoch-2",
      binding: VERIFIED_ACCOUNT_B,
      updatedAt: 1_700_000_050_000
    };
    expect(evaluateReconciliationEligibility(writeScopeA1, sessionB)).toEqual({
      allowed: false,
      reason: "ACCOUNT_MISMATCH"
    });

    expect(evaluateReconciliationEligibility(writeScopeA1, { ...sessionA1, authEpochId: "epoch-2" })).toEqual({
      allowed: false,
      reason: "AUTH_EPOCH_ROTATED"
    });

    const unverifiedSession: AuthSessionRecord = {
      schemaVersion: "1.0.0",
      authEpochId: "epoch-3",
      binding: { status: "unverified", calendarId: "primary", reason: "empty_calendar_unverified" },
      updatedAt: 1_700_000_060_000
    };
    expect(evaluateReconciliationEligibility(writeScopeA1, unverifiedSession)).toEqual({
      allowed: false,
      reason: "UNVERIFIED_CURRENT_ACCOUNT"
    });
    expect(
      evaluateReconciliationEligibility(createWriteAccountScope(unverifiedSession), sessionA1)
    ).toEqual({
      allowed: false,
      reason: "UNVERIFIED_WRITE_RECORD"
    });
  });
});
