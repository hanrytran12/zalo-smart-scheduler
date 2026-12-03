import { describe, expect, it } from "vitest";
import { ServiceWorkerOrchestrator, type TabPushMessenger } from "../src/background/orchestrator.js";
import { ServiceWorkerRuntimeStore } from "../src/background/runtime-store.js";
import type { RuntimeSenderLike } from "../src/background/sender-guard.js";
import { GoogleCalendarClient } from "../src/calendar/calendar-client.js";
import type { ContentPushMessage } from "../src/content/content-controller.js";
import type { CompleteEventDraft, EventDraft } from "../src/domain/schemas.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import { STORAGE_KEYS, type SuggestionQueueStore } from "../src/domain/storage-schemas.js";
import type { ExtractionResult, LlmExtractor } from "../src/llm/extractor-port.js";
import { GeminiExtractor } from "../src/llm/gemini-extractor.js";

const RUNTIME_ID = "ext-zss-flows";
const POPUP: RuntimeSenderLike = { id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}/src/ui/popup/index.html`, frameId: 0 };
const TAB_10: RuntimeSenderLike = { id: RUNTIME_ID, url: "https://chat.zalo.me/", frameId: 0, tab: { id: 10 } };
const TAB_20: RuntimeSenderLike = { id: RUNTIME_ID, url: "https://chat.zalo.me/", frameId: 0, tab: { id: 20 } };

const DRAFT: EventDraft = {
  status: "found", title: "Họp tuần", startISO: "2026-12-08T10:00:00+07:00", endISO: "2026-12-08T11:00:00+07:00",
  location: "Q1", partialTemporal: { knownDateISO: "2026-12-08", knownTime24h: "10:00", meridiemHint: "am" },
  missingFields: [], ambiguityNote: null, sourceSnippet: "Mai 10h họp tuần tại Q1"
};
const COMPLETE: CompleteEventDraft = {
  title: "Họp tuần", startISO: "2026-12-08T10:00:00+07:00", endISO: "2026-12-08T11:00:00+07:00",
  location: "Q1", sourceSnippet: "Mai 10h họp tuần tại Q1", missingFields: []
};

function createBase(nowMs: number, apiKey: string) {
  const local = createInMemoryStorageArea();
  const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
  const barrier = new TrustedStorageBarrier({ setAccessLevel: async () => undefined });
  const locks = new OrderedLockCoordinator(createInMemoryLockManager());
  const store = new ServiceWorkerRuntimeStore({ local, session, barrier, locks, nowMs: () => nowMs });
  const seedKey = () => local.set({ [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: apiKey, model: "gemini-2.5-flash", defaultDurationMinutes: 60 } });
  return { local, session, barrier, locks, store, seedKey };
}

describe("extension-runtime: Multi-Tab Dedupe, Shared Rate Limiter, Wipe Concurrency, and Context Menu Fallback", () => {
  it("deduplicates concurrent multi-tab detections onto 1 Gemini call and suppresses subsequent duplicates (AC-11)", async () => {
    const { local, barrier, locks, store, seedKey } = createBase(5_000, "AIzaKey1234567890");
    await seedKey();
    let geminiCalls = 0;
    let releaseFirst: () => void = () => undefined;
    const gate = new Promise<void>((r) => { releaseFirst = r; });
    const calendarClient = new GoogleCalendarClient({ local, barrier, locks, identity: { getAuthToken: async () => null, removeCachedAuthToken: async () => undefined } });
    const orchestrator = new ServiceWorkerOrchestrator({
      runtimeId: RUNTIME_ID, store, calendarClient, nowMs: () => 5_000,
      createExtractor: (): LlmExtractor => ({
        extract: async () => { geminiCalls += 1; await gate; return { ok: true, status: "found", confidence: 0.9, belowThreshold: false, draft: DRAFT, groundingScore: 1, attemptsUsed: 1, latencyMs: 10 }; },
        testConnection: async () => ({ ok: true, model: "gemini-2.5-flash", latencyMs: 5 })
      })
    });
    await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    await orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-1", label: "Team", enabled: true }, POPUP);
    const payload = {
      version: 1, type: "EXTRACT_AUTOMATIC", requestId: "r-mt", chatId: "chat-1",
      messages: [{ sourceMessageId: "same-msg-1", chatId: "chat-1", text: "Mai 10h họp tuần tại Q1", timestampMs: 5_000 }],
      referenceTimeISO: "2026-12-07T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    };
    const p1 = orchestrator.handleMessage(payload, TAB_10);
    const p2 = orchestrator.handleMessage(payload, TAB_20);
    await new Promise((r) => setTimeout(r, 15));
    releaseFirst();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(geminiCalls).toBe(1);
    expect([r1, r2].map((r) => (r.ok ? (r.data as { status: string }).status : "err")).sort()).toEqual(["skipped", "suggested"]);
    expect(await orchestrator.handleMessage(payload, TAB_20)).toEqual({ ok: true, data: { status: "skipped" } });
    expect(geminiCalls).toBe(1);
  });

  it("enforces shared all-attempt rate limit (10 attempts / 60s including retries) across sources (AC-11)", async () => {
    const { local, barrier, locks, store, seedKey } = createBase(10_000, "AIzaRateKey12345678");
    await seedKey();
    let httpCount = 0;
    const eventJson = JSON.stringify({
      status: "found", confidence: 0.91, missingFields: [], ambiguityNote: null,
      event: { title: "Họp tuần", startISO: "2026-12-08T10:00:00+07:00", endISO: null, location: "Q1", partialTemporal: { knownDateISO: "2026-12-08", knownTime24h: "10:00", meridiemHint: "am" }, sourceSnippet: "Mai 10h họp tuần tại Q1" }
    });
    const validBody = JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: eventJson }] } }] });
    const fetchFn = async (): Promise<Response> => {
      httpCount += 1;
      return httpCount % 2 === 1 ? new Response("Busy", { status: 503 }) : new Response(validBody, { status: 200 });
    };
    const calendarClient = new GoogleCalendarClient({ local, barrier, locks, identity: { getAuthToken: async () => null, removeCachedAuthToken: async () => undefined } });
    const orchestrator = new ServiceWorkerOrchestrator({
      runtimeId: RUNTIME_ID, store, calendarClient, nowMs: () => 10_000,
      createExtractor: ({ apiKey, model, rateLimiter }) =>
        new GeminiExtractor({ apiKey, model, rateLimiter, fetchFn, sleep: async () => undefined, retryBaseMs: 1, retryJitterMs: 0 })
    });
    await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    for (let i = 0; i < 5; i += 1) {
      const res = await orchestrator.handleMessage({
        version: 1, type: "EXTRACT_MANUAL", requestId: `rl-${i}`, text: "Mai 10h họp tuần tại Q1",
        referenceTimeISO: "2026-12-07T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
      }, POPUP);
      expect(res.ok).toBe(true);
    }
    expect(httpCount).toBe(10);
    const blocked = await orchestrator.handleMessage({
      version: 1, type: "EXTRACT_MANUAL", requestId: "rl-6", text: "Mai 10h họp tuần tại Q1",
      referenceTimeISO: "2026-12-07T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    }, POPUP);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error.code).toBe("RATE_LIMITED");
    expect(httpCount).toBe(10);
  });

  it("aborts and discards in-flight extractions on consent revocation/wipe and supports Context Menu fallback end-to-end (AC-08, AC-12, AC-20)", async () => {
    const { local, session, barrier, locks, store, seedKey } = createBase(20_000, "AIzaWipeKey12345678");
    await seedKey();
    const pushedToTab: Array<{ tabId: number; message: ContentPushMessage }> = [];
    const broadcasts: ContentPushMessage[] = [];
    const tabMessenger: TabPushMessenger = {
      sendToTab: async (tabId, message) => { pushedToTab.push({ tabId, message }); },
      broadcastToZaloTabs: async (message) => { broadcasts.push(message); }
    };
    let holdSlow = true;
    let sawAbortSignal = false;
    let releaseSlow: (v: ExtractionResult) => void = () => undefined;
    let startedSlow: () => void = () => undefined;
    const slowStarted = new Promise<void>((r) => { startedSlow = r; });

    const calendarClient = new GoogleCalendarClient({
      local, barrier, locks,
      identity: { getAuthToken: async () => "tok-cm", removeCachedAuthToken: async () => undefined },
      identityProbe: { resolveVerifiedAccountId: async () => "acct-cm" },
      fetchFn: async (url) => url.includes("/revoke")
        ? new Response("", { status: 200 })
        : url.includes("maxResults=1")
          ? new Response(JSON.stringify({ items: [] }), { status: 200 })
          : new Response(JSON.stringify({ htmlLink: "https://calendar.google.com/calendar/event?eid=cm1" }), { status: 200 })
    });
    const orchestrator = new ServiceWorkerOrchestrator({
      runtimeId: RUNTIME_ID, store, calendarClient, tabMessenger, nowMs: () => 20_000,
      createExtractor: (): LlmExtractor => ({
        extract: async (req) => {
          if (holdSlow) {
            req.signal?.addEventListener("abort", () => { sawAbortSignal = true; });
            startedSlow();
            return new Promise<ExtractionResult>((r) => { releaseSlow = r; });
          }
          expect(req.messages[0]).not.toContain("999888");
          return { ok: true, status: "found", confidence: 0.9, belowThreshold: false, draft: DRAFT, groundingScore: 1, attemptsUsed: 1, latencyMs: 5 };
        },
        testConnection: async () => ({ ok: true, model: "gemini-2.5-flash", latencyMs: 5 })
      })
    });

    await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    const inFlight = orchestrator.handleMessage({
      version: 1, type: "EXTRACT_MANUAL", requestId: "r-wipe", text: "Mai 10h họp tuần tại Q1",
      referenceTimeISO: "2026-12-07T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    }, POPUP);
    await slowStarted;

    const revoked = await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: false, acknowledgedTermsVersion: "rev3" }, POPUP);
    expect(revoked.ok && sawAbortSignal).toBe(true);
    expect(broadcasts).toEqual([{ type: "CLEAR_SUGGESTIONS" }]);
    releaseSlow({ ok: true, status: "found", confidence: 0.95, belowThreshold: false, draft: DRAFT, groundingScore: 1, attemptsUsed: 1, latencyMs: 30 });
    expect(await inFlight).toEqual({ ok: true, data: { status: "skipped" } });
    expect((await session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS]).toBeUndefined();

    holdSlow = false;
    await seedKey();
    await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    await orchestrator.handleMessage({ version: 1, type: "AUTH_CONNECT" }, POPUP);

    const cmRes = await orchestrator.handleContextMenuSelection("Mai 10h họp tuần tại Q1, OTP 999888", 10, "2026-12-07T09:00:00+07:00", "Asia/Ho_Chi_Minh");
    expect(cmRes.ok && pushedToTab.length === 1).toBe(true);
    const pushedId = pushedToTab[0]!.message.item!.suggestionId;
    expect((await orchestrator.handleMessage({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: pushedId, draftRevision: 0, expectedChatId: null, draft: COMPLETE }, TAB_20)).ok).toBe(false);
    const okSave = await orchestrator.handleMessage({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: pushedId, draftRevision: 0, expectedChatId: null, draft: COMPLETE }, TAB_10);
    expect(okSave.ok && (okSave.data as { saved: boolean }).saved).toBe(true);
    const savedQueue = (await session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS] as SuggestionQueueStore;
    expect(savedQueue.items.find((x) => x.suggestionId === pushedId)?.state).toBe("Saved");
  });
});
