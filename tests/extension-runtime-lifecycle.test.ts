import { describe, expect, it } from "vitest";
import { ServiceWorkerOrchestrator } from "../src/background/orchestrator.js";
import { ServiceWorkerRuntimeStore } from "../src/background/runtime-store.js";
import type { RuntimeSenderLike } from "../src/background/sender-guard.js";
import { GoogleCalendarClient } from "../src/calendar/calendar-client.js";
import { isActiveChatContextQuery, isAuthorizedExtensionSender } from "../src/content/content-entry.js";
import type { CompleteEventDraft, EventDraft } from "../src/domain/schemas.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import {
  STORAGE_KEYS,
  type ConsentRecord,
  type EventWriteStore,
  type SettingsRecord,
  type WatchedChatsStore
} from "../src/domain/storage-schemas.js";
import type { LlmExtractor } from "../src/llm/extractor-port.js";

const RUNTIME_ID = "ext-zss-life";
const POPUP: RuntimeSenderLike = { id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}/src/ui/popup/index.html`, frameId: 0 };
const TAB_1: RuntimeSenderLike = { id: RUNTIME_ID, url: "https://chat.zalo.me/", frameId: 0, tab: { id: 1 } };
const TAB_2: RuntimeSenderLike = { id: RUNTIME_ID, url: "https://chat.zalo.me/", frameId: 0, tab: { id: 2 } };

const DRAFT: EventDraft = {
  status: "found", title: "Họp chiều", startISO: "2026-12-09T14:00:00+07:00", endISO: "2026-12-09T15:00:00+07:00",
  location: "P302", partialTemporal: { knownDateISO: "2026-12-09", knownTime24h: "14:00", meridiemHint: "pm" },
  missingFields: [], ambiguityNote: null, sourceSnippet: "Mai 14h họp chiều tại P302"
};
const COMPLETE: CompleteEventDraft = {
  title: "Họp chiều", startISO: "2026-12-09T14:00:00+07:00", endISO: "2026-12-09T15:00:00+07:00",
  location: "P302", sourceSnippet: "Mai 14h họp chiều tại P302", missingFields: []
};

function setupEnv(orderLog?: string[], holdReconcile?: { promise: Promise<void> }) {
  const local = createInMemoryStorageArea();
  const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
  const barrier = new TrustedStorageBarrier({ setAccessLevel: async () => undefined });
  const locks = new OrderedLockCoordinator(createInMemoryLockManager());
  const store = new ServiceWorkerRuntimeStore({ local, session, barrier, locks, nowMs: () => 50_000 });
  const calendarClient = new GoogleCalendarClient({
    local, barrier, locks,
    identity: { getAuthToken: async () => "tok-life", removeCachedAuthToken: async () => undefined },
    identityProbe: { resolveVerifiedAccountId: async () => "acct-life" },
    fetchFn: async (url, init) => {
      if (url.includes("/revoke")) return new Response("", { status: 200 });
      if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      if (init.method === "GET") {
        if (holdReconcile) await holdReconcile.promise;
        orderLog?.push("reconcile-get");
        return new Response("", { status: 404 });
      }
      orderLog?.push("calendar-post");
      return new Response(JSON.stringify({ htmlLink: "https://calendar.google.com/calendar/event?eid=ok2" }), { status: 200 });
    }
  });
  let extractCount = 0;
  const orchestrator = new ServiceWorkerOrchestrator({
    runtimeId: RUNTIME_ID, store, calendarClient, nowMs: () => 50_000,
    createExtractor: (): LlmExtractor => ({
      extract: async () => {
        extractCount += 1;
        return { ok: true, status: "found", confidence: 0.9, belowThreshold: false, draft: DRAFT, groundingScore: 1, attemptsUsed: 1, latencyMs: 4 };
      },
      testConnection: async () => ({ ok: true, model: "gemini-2.5-flash", latencyMs: 4 })
    })
  });
  return { local, session, store, orchestrator, getExtractCount: () => extractCount };
}

describe("extension-runtime: Scoped Data Wipe, Dismiss Dedupe, Boot Reconciliation Ordering, and Active-Chat Query", () => {
  it("executes all 4 CLEAR_LOCAL_DATA scopes cleanly and preserves saving writes as unknown_external_outcome", async () => {
    const { local, session, orchestrator } = setupEnv();
    await local.set({
      [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaWipeScopeKey1234", model: "gemini-2.5-flash", defaultDurationMinutes: 60 }
    });
    await session.set({ [STORAGE_KEYS.MANUAL_DRAFT]: { schemaVersion: "1.0.0", text: "Nháp họp", updatedAt: 40_000 } });
    await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    await orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-1", label: "Nhóm 1", enabled: true }, POPUP);
    await orchestrator.handleMessage({ version: 1, type: "AUTH_CONNECT" }, POPUP);
    const liveAuth = (await local.get(STORAGE_KEYS.AUTH_SESSION))[STORAGE_KEYS.AUTH_SESSION] as { authEpochId: string };
    await local.set({
      [STORAGE_KEYS.EVENT_WRITES]: {
        schemaVersion: "1.0.0",
        entries: {
          abcde12345: {
            calendarEventId: "abcde12345", suggestionId: "sug-1", fingerprint: "fp-1",
            accountScope: { bindingStatus: "verified", providerAccountId: "acct-life", calendarId: "primary", authEpochId: liveAuth.authEpochId },
            state: "saving", canonicalStartUtc: "2026-12-09T07:00:00.000Z", canonicalEndUtc: "2026-12-09T08:00:00.000Z",
            titleHash: "h1", htmlLink: null, attemptCount: 1, startedAt: 40_000, updatedAt: 40_000
          }
        }
      }
    });

    // 1. watched_chats clears only watched list, preserving consent & key
    expect((await orchestrator.handleMessage({ version: 1, type: "CLEAR_LOCAL_DATA", scope: "watched_chats" }, POPUP)).ok).toBe(true);
    expect(((await local.get(STORAGE_KEYS.WATCHED_CHATS))[STORAGE_KEYS.WATCHED_CHATS] as WatchedChatsStore).chats).toEqual({});
    expect(((await local.get(STORAGE_KEYS.SETTINGS))[STORAGE_KEYS.SETTINGS] as SettingsRecord).geminiApiKey).toBe("AIzaWipeScopeKey1234");

    // 2. history clears manual draft/dedupe/suggestions & marks saving writes unknown_external_outcome while preserving key
    expect((await orchestrator.handleMessage({ version: 1, type: "CLEAR_LOCAL_DATA", scope: "history" }, POPUP)).ok).toBe(true);
    expect((await session.get(STORAGE_KEYS.MANUAL_DRAFT))[STORAGE_KEYS.MANUAL_DRAFT]).toBeUndefined();
    const writes = (await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore;
    expect(writes.entries["abcde12345"]?.state).toBe("unknown_external_outcome");
    expect(((await local.get(STORAGE_KEYS.SETTINGS))[STORAGE_KEYS.SETTINGS] as SettingsRecord).geminiApiKey).toBe("AIzaWipeScopeKey1234");

    // 3. credentials wipes Gemini key & disconnects Google while preserving consent
    expect((await orchestrator.handleMessage({ version: 1, type: "CLEAR_LOCAL_DATA", scope: "credentials" }, POPUP)).ok).toBe(true);
    expect(((await local.get(STORAGE_KEYS.SETTINGS))[STORAGE_KEYS.SETTINGS] as SettingsRecord).geminiApiKey).toBe("");
    expect(((await local.get(STORAGE_KEYS.CONSENT))[STORAGE_KEYS.CONSENT] as ConsentRecord).granted).toBe(true);

    // 4. factory_reset revokes consent and clears all local state
    expect((await orchestrator.handleMessage({ version: 1, type: "CLEAR_LOCAL_DATA", scope: "factory_reset" }, POPUP)).ok).toBe(true);
    expect(((await local.get(STORAGE_KEYS.CONSENT))[STORAGE_KEYS.CONSENT] as ConsentRecord).granted).toBe(false);
  });

  it("enforces DISMISS_SUGGESTION ownership and dedupes dismissed messages, and awaits boot reconciliation before new Calendar writes", async () => {
    const orderLog: string[] = [];
    let releaseReconcile: () => void = () => undefined;
    const holdReconcile = { promise: new Promise<void>((r) => { releaseReconcile = r; }) };
    const { local, orchestrator, getExtractCount } = setupEnv(orderLog, holdReconcile);

    await local.set({
      [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaOrderKey12345678", model: "gemini-2.5-flash", defaultDurationMinutes: 60 }
    });
    await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    await orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-d", label: "D", enabled: true }, POPUP);
    await orchestrator.handleMessage({ version: 1, type: "AUTH_CONNECT" }, POPUP);

    // Seed a pending saving entry for the verified account & epoch to exercise boot reconciliation ordering
    const auth = (await local.get(STORAGE_KEYS.AUTH_SESSION))[STORAGE_KEYS.AUTH_SESSION] as { authEpochId: string };
    await local.set({
      [STORAGE_KEYS.EVENT_WRITES]: {
        schemaVersion: "1.0.0",
        entries: {
          bcdef23456: {
            calendarEventId: "bcdef23456", suggestionId: "sug-old", fingerprint: "fp-old",
            accountScope: { bindingStatus: "verified", providerAccountId: "acct-life", calendarId: "primary", authEpochId: auth.authEpochId },
            state: "saving", canonicalStartUtc: "2026-12-09T07:00:00.000Z", canonicalEndUtc: "2026-12-09T08:00:00.000Z",
            titleHash: "h2", htmlLink: null, attemptCount: 1, startedAt: 45_000, updatedAt: 45_000
          }
        }
      }
    });

    const msgReq = {
      version: 1, type: "EXTRACT_AUTOMATIC", requestId: "r-dis", chatId: "chat-d",
      messages: [{ sourceMessageId: "m-dis", chatId: "chat-d", text: "Mai 14h họp chiều tại P302", timestampMs: 50_000 }],
      referenceTimeISO: "2026-12-08T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    };
    const res1 = await orchestrator.handleMessage(msgReq, TAB_1);
    const sugId1 = (res1 as { ok: true; data: { suggestionId: string } }).data.suggestionId;
    expect((await orchestrator.handleMessage({ version: 1, type: "DISMISS_SUGGESTION", suggestionId: sugId1, draftRevision: 0 }, TAB_2)).ok).toBe(false);
    expect((await orchestrator.handleMessage({ version: 1, type: "DISMISS_SUGGESTION", suggestionId: sugId1, draftRevision: 9 }, TAB_1)).ok).toBe(false);
    expect((await orchestrator.handleMessage({ version: 1, type: "DISMISS_SUGGESTION", suggestionId: sugId1, draftRevision: 0 }, TAB_1)).ok).toBe(true);
    expect(await orchestrator.handleMessage(msgReq, TAB_1)).toEqual({ ok: true, data: { status: "skipped" } });
    expect(getExtractCount()).toBe(1);

    // Boot reconciliation must complete BEFORE CREATE_CALENDAR_EVENT dispatches POST
    const manualRes = await orchestrator.handleMessage({
      version: 1, type: "EXTRACT_MANUAL", requestId: "r-ord", text: "Mai 14h họp chiều tại P302",
      referenceTimeISO: "2026-12-08T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    }, POPUP);
    const manualId = (manualRes as { ok: true; data: { suggestionId: string } }).data.suggestionId;
    const bootPromise = orchestrator.triggerBootReconciliation();
    const savePromise = orchestrator.handleMessage({
      version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: manualId, draftRevision: 0, expectedChatId: null, draft: COMPLETE
    }, POPUP);
    releaseReconcile();
    await Promise.all([bootPromise, savePromise]);
    expect(orderLog).toEqual(["reconcile-get", "calendar-post"]);

    // Content-entry active-chat query & null-sender fail-closed checks
    expect(isActiveChatContextQuery({ type: "GET_ACTIVE_CHAT_CONTEXT" })).toBe(true);
    expect(isActiveChatContextQuery(null)).toBe(false);
    expect(isAuthorizedExtensionSender(null, RUNTIME_ID)).toBe(false);
    expect(isAuthorizedExtensionSender({ id: RUNTIME_ID }, RUNTIME_ID)).toBe(true);
  });
});
