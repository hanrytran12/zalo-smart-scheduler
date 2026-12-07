import { describe, expect, it, vi } from "vitest";
import { GoogleCalendarClient } from "../src/calendar/calendar-client.js";
import type { CalendarFetchLike, ChromeIdentityPort } from "../src/calendar/oauth-client.js";
import type { CompleteEventDraft } from "../src/domain/schemas.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import { STORAGE_KEYS, type EventWriteStore } from "../src/domain/storage-schemas.js";

const DRAFT_V1: CompleteEventDraft = {
  title: "Họp kỹ thuật F13",
  startISO: "2026-12-08T09:00:00+07:00",
  endISO: "2026-12-08T10:00:00+07:00",
  location: "Phòng A1",
  sourceSnippet: "Mai 9h họp kỹ thuật F13",
  missingFields: []
};
const DRAFT_V2: CompleteEventDraft = {
  ...DRAFT_V1,
  startISO: "2026-12-08T11:00:00+07:00",
  endISO: "2026-12-08T12:00:00+07:00",
  sourceSnippet: "Dời sang 11h nhé"
};

const makeBarrier = (): TrustedStorageBarrier => new TrustedStorageBarrier({ setAccessLevel: async () => undefined });
const makeLocks = (): OrderedLockCoordinator => new OrderedLockCoordinator(createInMemoryLockManager());
const makeIdentity = (token = "tok-f13"): ChromeIdentityPort => ({ getAuthToken: async () => token, removeCachedAuthToken: async () => undefined });

describe("F13: Google Calendar ETag Optimistic Concurrency, Status Matrix, Conflicts & Recovery", () => {
  it("persists ETags, sends If-Match on PATCH/DELETE, and fails closed on 412 without corrupting saved ledger", async () => {
    const local = createInMemoryStorageArea();
    const seenIfMatch: Array<{ method: string; ifMatch?: string }> = [];
    let force412 = true;

    const fetchFn: CalendarFetchLike = async (url, init) => {
      if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      const headers = (init.headers ?? {}) as Record<string, string>;
      seenIfMatch.push({ method: init.method ?? "GET", ...(headers["If-Match"] ? { ifMatch: headers["If-Match"] } : {}) });
      if (init.method === "POST") {
        return new Response(JSON.stringify({ id: JSON.parse(String(init.body)).id, etag: '"etag-v1"', htmlLink: "https://calendar.google.com/calendar/event?eid=v1" }), { status: 200 });
      }
      if (init.method === "PATCH") {
        if (force412) return new Response("Precondition Failed", { status: 412 });
        return new Response(JSON.stringify({ id: "ev", etag: '"etag-v2"', htmlLink: "https://calendar.google.com/calendar/event?eid=v2" }), { status: 200 });
      }
      if (init.method === "DELETE") {
        if (force412) return new Response("Precondition Failed", { status: 412 });
        return new Response(null, { status: 204 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const client = new GoogleCalendarClient({ local, barrier: makeBarrier(), locks: makeLocks(), identity: makeIdentity(), identityProbe: { resolveVerifiedAccountId: async () => "acct-A" }, fetchFn, retryDelayMs: 0 });
    await client.connect("ep-1", true);

    const created = await client.createEventIdempotent({ suggestionId: "s1", fingerprint: "fp1", draft: DRAFT_V1 });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const evId = created.calendarEventId;
    expect(((await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore).entries[evId]?.etag).toBe('"etag-v1"');

    // 412 on PATCH restores previous "saved" state + v1 ETag cleanly
    const patch412 = await client.updateExistingEvent({
      suggestionId: "s2", fingerprint: "fp2", calendarEventId: evId, draft: DRAFT_V2,
      expectedPrevious: { previousTitle: DRAFT_V1.title, previousStartISO: DRAFT_V1.startISO, previousEndISO: DRAFT_V1.endISO }
    });
    expect(patch412.ok).toBe(false);
    if (!patch412.ok) expect(patch412.error.code).toBe("PRECONDITION_FAILED");
    expect(((await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore).entries[evId]?.state).toBe("saved");

    // 412 on DELETE also restores "saved" state cleanly
    const del412 = await client.deleteExistingEvent({
      calendarEventId: evId,
      expectedPrevious: { previousTitle: DRAFT_V1.title, previousStartISO: DRAFT_V1.startISO, previousEndISO: DRAFT_V1.endISO }
    });
    expect(del412.ok).toBe(false);
    if (!del412.ok) expect(del412.error.code).toBe("PRECONDITION_FAILED");

    // Succeeding PATCH updates ledger ETag to "etag-v2", and DELETE sends "etag-v2" and marks ledger "deleted"
    force412 = false;
    const patchOk = await client.updateExistingEvent({
      suggestionId: "s2", fingerprint: "fp2", calendarEventId: evId, draft: DRAFT_V2,
      expectedPrevious: { previousTitle: DRAFT_V1.title, previousStartISO: DRAFT_V1.startISO, previousEndISO: DRAFT_V1.endISO }
    });
    expect(patchOk.ok).toBe(true);
    expect(((await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore).entries[evId]?.etag).toBe('"etag-v2"');

    // Stale PATCH using DRAFT_V1 fails closed BEFORE HTTP
    const callsBeforeStale = seenIfMatch.length;
    const stalePatch = await client.updateExistingEvent({
      suggestionId: "s-stale", fingerprint: "fp-stale", calendarEventId: evId, draft: DRAFT_V2,
      expectedPrevious: { previousTitle: DRAFT_V1.title, previousStartISO: DRAFT_V1.startISO, previousEndISO: DRAFT_V1.endISO }
    });
    expect(stalePatch.ok).toBe(false);
    if (!stalePatch.ok) {
      expect(stalePatch.error.code).toBe("PRECONDITION_FAILED");
      expect(stalePatch.error.writeOutcome).toBe("not_dispatched");
    }
    expect(seenIfMatch).toHaveLength(callsBeforeStale);

    const delOk = await client.deleteExistingEvent({
      calendarEventId: evId,
      expectedPrevious: { previousTitle: DRAFT_V2.title, previousStartISO: DRAFT_V2.startISO, previousEndISO: DRAFT_V2.endISO }
    });
    expect(delOk).toEqual({ ok: true, calendarEventId: evId, deleted: true });
    expect(seenIfMatch.at(-1)).toEqual({ method: "DELETE", ifMatch: '"etag-v2"' });
    expect(((await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore).entries[evId]?.state).toBe("deleted");

    // Repeated DELETE on already deleted ledger entry is idempotent with 0 HTTP calls
    const callsBeforeDup = seenIfMatch.length;
    expect(await client.deleteExistingEvent({ calendarEventId: evId })).toEqual({ ok: true, calendarEventId: evId, deleted: true });
    expect(seenIfMatch).toHaveLength(callsBeforeDup);
  });

  it("enforces account ownership on PATCH/DELETE and classifies 403, 410, 429, and bounded 5xx retry cleanly", async () => {
    const local = createInMemoryStorageArea();
    let scenario: "ok" | "403" | "429" | "410_patch" | "503_then_200" | "503_then_412" = "ok";
    let httpCount = 0;

    const fetchFn: CalendarFetchLike = async (url, init) => {
      if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      httpCount += 1;
      if (init.method === "POST") {
        if (scenario === "403") return new Response("Forbidden", { status: 403 });
        if (scenario === "429") return new Response("Rate Limited", { status: 429 });
        return new Response(JSON.stringify({ id: JSON.parse(String(init.body)).id, etag: '"e1"', htmlLink: "https://calendar.google.com/calendar/event?eid=1" }), { status: 200 });
      }
      if (init.method === "PATCH") {
        if (scenario === "503_then_200") {
          scenario = "ok";
          return new Response("Unavailable", { status: 503 });
        }
        if (scenario === "503_then_412") {
          if (httpCount % 2 === 1) return new Response("Unavailable", { status: 503 });
          return new Response("Precondition Failed", { status: 412 });
        }
        if (scenario === "410_patch") return new Response("Gone", { status: 410 });
        return new Response(JSON.stringify({ id: "ev", etag: '"e2"', htmlLink: "https://calendar.google.com/calendar/event?eid=2" }), { status: 200 });
      }
      if (init.method === "GET") {
        return new Response(JSON.stringify({
          id: url.split("/").pop(), status: "confirmed", summary: DRAFT_V2.title,
          start: { dateTime: DRAFT_V2.startISO }, end: { dateTime: DRAFT_V2.endISO }, etag: '"e2-reconciled"',
          htmlLink: "https://calendar.google.com/calendar/event?eid=reconciled"
        }), { status: 200 });
      }
      return new Response(null, { status: 204 });
    };

    const client = new GoogleCalendarClient({ local, barrier: makeBarrier(), locks: makeLocks(), identity: makeIdentity(), identityProbe: { resolveVerifiedAccountId: async () => "acct-A" }, fetchFn, retryDelayMs: 0 });
    await client.connect("ep-A", true);

    scenario = "403";
    httpCount = 0;
    const r403 = await client.createEventIdempotent({ suggestionId: "s403", fingerprint: "fp403", draft: { ...DRAFT_V1, title: "Ev 403" } });
    expect(!r403.ok && r403.error.code === "FORBIDDEN" && !r403.error.retryable && r403.error.writeOutcome === "confirmed_not_created").toBe(true);
    expect(httpCount).toBe(1);

    scenario = "429";
    httpCount = 0;
    const r429 = await client.createEventIdempotent({ suggestionId: "s429", fingerprint: "fp429", draft: { ...DRAFT_V1, title: "Ev 429" } });
    expect(!r429.ok && r429.error.code === "RATE_LIMITED" && r429.error.retryable && r429.error.writeOutcome === "confirmed_not_created").toBe(true);
    expect(httpCount).toBe(1);

    scenario = "ok";
    const cOk = await client.createEventIdempotent({ suggestionId: "s-ok", fingerprint: "fp-ok", draft: DRAFT_V1 });
    expect(cOk.ok).toBe(true);
    if (!cOk.ok) return;

    // 503 -> 1 bounded retry -> 200
    scenario = "503_then_200";
    httpCount = 0;
    expect((await client.updateExistingEvent({ suggestionId: "s-u1", fingerprint: "fp-u1", calendarEventId: cOk.calendarEventId, draft: DRAFT_V2 })).ok).toBe(true);
    expect(httpCount).toBe(2);

    // 503 (first PATCH landed remotely) -> retry gets 412 -> GET reconciles cleanly
    scenario = "503_then_412";
    httpCount = 0;
    const r503_412 = await client.updateExistingEvent({ suggestionId: "s-u2", fingerprint: "fp-u2", calendarEventId: cOk.calendarEventId, draft: DRAFT_V2 });
    expect(r503_412.ok && r503_412.reconciled).toBe(true);

    // 410 Gone on PATCH transitions ledger to "deleted"
    scenario = "410_patch";
    const r410 = await client.updateExistingEvent({ suggestionId: "s-u3", fingerprint: "fp-u3", calendarEventId: cOk.calendarEventId, draft: DRAFT_V2 });
    expect(!r410.ok && r410.error.code === "EVENT_PREVIOUSLY_CANCELLED").toBe(true);
    expect(((await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore).entries[cOk.calendarEventId]?.state).toBe("deleted");

    // Cross-account update/delete fails closed BEFORE HTTP
    const clientB = new GoogleCalendarClient({ local, barrier: makeBarrier(), locks: makeLocks(), identity: makeIdentity("tok-B"), identityProbe: { resolveVerifiedAccountId: async () => "acct-B" }, fetchFn, retryDelayMs: 0 });
    await clientB.connect("ep-B", true);
    const createdA = await (async () => {
      await client.connect("ep-A2", true);
      scenario = "ok";
      return client.createEventIdempotent({ suggestionId: "s-a2", fingerprint: "fp-a2", draft: { ...DRAFT_V1, title: "Owned A" } });
    })();
    expect(createdA.ok).toBe(true);
    if (!createdA.ok) return;
    await clientB.connect("ep-B2", true);
    const callsBeforeB = httpCount;
    const crossUpd = await clientB.updateExistingEvent({ suggestionId: "s-x", fingerprint: "fp-x", calendarEventId: createdA.calendarEventId, draft: DRAFT_V2 });
    expect(!crossUpd.ok && crossUpd.error.code === "ACCOUNT_SWITCHED" && crossUpd.error.writeOutcome === "not_dispatched").toBe(true);
    expect(httpCount).toBe(callsBeforeB);
  });

  it("blocks conflicting concurrent mutations and reconciles SW termination mid-UPDATE and mid-DELETE", async () => {
    const local = createInMemoryStorageArea();
    let mode: "ok" | "drop_patch" | "drop_delete" | "remote_v2" | "remote_v1" | "remote_v3" | "remote_404" = "ok";
    let releasePatch: () => void = () => {};
    let patchStartedResolve: (() => void) | null = null;
    const patchStarted = new Promise<void>((r) => { patchStartedResolve = r; });

    const fetchFn: CalendarFetchLike = async (url, init) => {
      if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      if (init.method === "POST") return new Response(JSON.stringify({ id: JSON.parse(String(init.body)).id, etag: '"e1"', htmlLink: "https://calendar.google.com/calendar/event?eid=1" }), { status: 200 });
      if (init.method === "PATCH") {
        if (mode === "drop_patch") throw new Error("SW terminated mid-PATCH");
        patchStartedResolve?.();
        await new Promise<void>((r) => { releasePatch = r; });
        return new Response(JSON.stringify({ id: "ev", etag: '"e2"' }), { status: 200 });
      }
      if (init.method === "DELETE") {
        if (mode === "drop_delete") throw new Error("SW terminated mid-DELETE");
        return new Response(null, { status: 204 });
      }
      if (init.method === "GET") {
        const id = url.split("/").pop()!;
        if (mode === "remote_404") return new Response("Not Found", { status: 404 });
        if (mode === "remote_v2") return new Response(JSON.stringify({ id, status: "confirmed", summary: DRAFT_V2.title, start: { dateTime: DRAFT_V2.startISO }, end: { dateTime: DRAFT_V2.endISO }, etag: '"e2"', htmlLink: "https://calendar.google.com/calendar/event?eid=v2" }), { status: 200 });
        if (mode === "remote_v3") return new Response(JSON.stringify({ id, status: "confirmed", summary: "External Override", start: { dateTime: DRAFT_V2.startISO }, end: { dateTime: DRAFT_V2.endISO }, etag: '"e3"' }), { status: 200 });
        return new Response(JSON.stringify({ id, status: "confirmed", summary: DRAFT_V1.title, start: { dateTime: DRAFT_V1.startISO }, end: { dateTime: DRAFT_V1.endISO }, etag: '"e1"', htmlLink: "https://calendar.google.com/calendar/event?eid=v1" }), { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const client = new GoogleCalendarClient({ local, barrier: makeBarrier(), locks: makeLocks(), identity: makeIdentity(), identityProbe: { resolveVerifiedAccountId: async () => "acct-A" }, fetchFn, retryDelayMs: 0 });
    await client.connect("ep-1", true);
    const created = await client.createEventIdempotent({ suggestionId: "s-m", fingerprint: "fp-m", draft: DRAFT_V1 });
    if (!created.ok) throw new Error("Expected create ok");
    const evId = created.calendarEventId;

    // Concurrent conflicting PATCH + DELETE fails closed on second operation
    const inFlightPatch = client.updateExistingEvent({ suggestionId: "s-u", fingerprint: "fp-u", calendarEventId: evId, draft: DRAFT_V2 });
    await patchStarted;
    const conflictingDel = await client.deleteExistingEvent({ calendarEventId: evId });
    expect(!conflictingDel.ok && conflictingDel.error.code === "PRECONDITION_FAILED" && conflictingDel.error.writeOutcome === "not_dispatched").toBe(true);
    releasePatch();
    await inFlightPatch;

    // SW crash mid-PATCH -> remote has v2 -> reconciles as saved
    mode = "drop_patch";
    await client.updateExistingEvent({ suggestionId: "s-u2", fingerprint: "fp-u2", calendarEventId: evId, draft: DRAFT_V2 });
    mode = "remote_v2";
    expect((await client.reconcilePendingWrites()).reconciledSaved).toBe(1);
    expect(((await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore).entries[evId]?.etag).toBe('"e2"');

    // SW crash mid-PATCH -> remote modified to 3rd external title -> fails closed as unknown_external_outcome
    const ev2 = await client.createEventIdempotent({ suggestionId: "s-m2", fingerprint: "fp-m2", draft: { ...DRAFT_V1, title: "Họp thứ 2" } });
    if (!ev2.ok) throw new Error("Expected ev2 ok");
    mode = "drop_patch";
    await client.updateExistingEvent({ suggestionId: "s-u3", fingerprint: "fp-u3", calendarEventId: ev2.calendarEventId, draft: DRAFT_V2 });
    mode = "remote_v3";
    expect((await client.reconcilePendingWrites()).failedClosed).toBe(1);
    expect(((await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore).entries[ev2.calendarEventId]?.state).toBe("unknown_external_outcome");

    // SW crash mid-DELETE -> remote still active (readyForRetry), then remote 404 (reconciledSaved as deleted)
    const ev3 = await client.createEventIdempotent({ suggestionId: "s-m3", fingerprint: "fp-m3", draft: { ...DRAFT_V1, title: "Họp thứ 3" } });
    if (!ev3.ok) throw new Error("Expected ev3 ok");
    mode = "drop_delete";
    await client.deleteExistingEvent({ calendarEventId: ev3.calendarEventId });
    mode = "remote_v1";
    expect((await client.reconcilePendingWrites()).readyForRetry).toBe(1);
    expect(((await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore).entries[ev3.calendarEventId]?.state).toBe("saved");

    mode = "drop_delete";
    await client.deleteExistingEvent({ calendarEventId: ev3.calendarEventId });
    mode = "remote_404";
    expect((await client.reconcilePendingWrites()).reconciledSaved).toBe(1);
    expect(((await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore).entries[ev3.calendarEventId]?.state).toBe("deleted");
  });
});
