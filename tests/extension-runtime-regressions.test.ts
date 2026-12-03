import { describe, expect, it } from "vitest";
import { ServiceWorkerOrchestrator, type TabPushMessenger } from "../src/background/orchestrator.js";
import { ServiceWorkerRuntimeStore } from "../src/background/runtime-store.js";
import { classifyExtensionSender, type RuntimeSenderLike } from "../src/background/sender-guard.js";
import { GoogleCalendarClient } from "../src/calendar/calendar-client.js";
import type { ContentPushMessage } from "../src/content/content-controller.js";
import type { EventDraft } from "../src/domain/schemas.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import { STORAGE_KEYS, type ConsentRecord, type SuggestionQueueStore, type WatchedChatsStore } from "../src/domain/storage-schemas.js";
import type { ExtractionResult, LlmExtractor } from "../src/llm/extractor-port.js";
import { prepareAutomaticExtraction } from "../src/prefilter/pipeline.js";

const RUNTIME_ID = "ext-zss-reg";
const POPUP: RuntimeSenderLike = { id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}/src/ui/popup/index.html`, frameId: 0 };
const OPTIONS_TAB: RuntimeSenderLike = {
  id: RUNTIME_ID,
  url: `chrome-extension://${RUNTIME_ID}/src/ui/options/index.html`,
  frameId: 0,
  tab: { id: 42, url: `chrome-extension://${RUNTIME_ID}/src/ui/options/index.html` }
};
const TAB_1: RuntimeSenderLike = { id: RUNTIME_ID, url: "https://chat.zalo.me/", frameId: 0, tab: { id: 1 } };

const DRAFT: EventDraft = {
  status: "found", title: "Họp kỹ thuật", startISO: "2026-12-10T10:00:00+07:00", endISO: "2026-12-10T11:00:00+07:00",
  location: "P401", partialTemporal: { knownDateISO: "2026-12-10", knownTime24h: "10:00", meridiemHint: "am" },
  missingFields: [], ambiguityNote: null, sourceSnippet: "Mai 10h họp kỹ thuật tại P401"
};

function createEnv(nowMs: () => number, extractImpl: (req: Parameters<LlmExtractor["extract"]>[0]) => Promise<ExtractionResult>, tabMessenger?: TabPushMessenger) {
  const local = createInMemoryStorageArea();
  const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
  const barrier = new TrustedStorageBarrier({ setAccessLevel: async () => undefined });
  const locks = new OrderedLockCoordinator(createInMemoryLockManager());
  const store = new ServiceWorkerRuntimeStore({ local, session, barrier, locks, nowMs });
  const calendarClient = new GoogleCalendarClient({ local, barrier, locks, identity: { getAuthToken: async () => null, removeCachedAuthToken: async () => undefined } });
  const orchestrator = new ServiceWorkerOrchestrator({
    runtimeId: RUNTIME_ID, store, calendarClient, tabMessenger, nowMs,
    createExtractor: (): LlmExtractor => ({
      extract: extractImpl,
      testConnection: async () => ({ ok: true, model: "gemini-2.5-flash", latencyMs: 5 })
    })
  });
  const seedKey = () => local.set({
    [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaRegKey1234567890", model: "gemini-2.5-flash", defaultDurationMinutes: 60 }
  });
  return { local, session, store, orchestrator, seedKey };
}

describe("extension-runtime: Regression Suite (B1 full-tab options, B2 boot stale-Extracting reap, B3 mid-flight opt-out/wipe)", () => {
  it("accepts full-tab MV3 options_page and embedded options_ui while rejecting spoofed Zalo iframes and tab-hosted popup (B1)", async () => {
    expect(classifyExtensionSender(OPTIONS_TAB, RUNTIME_ID)).toEqual({ ok: true, sender: { kind: "extension_page", page: "options", tabId: null } });
    expect(classifyExtensionSender({ id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}/src/ui/options/index.html`, frameId: 0, tab: { id: 7 } }, RUNTIME_ID).ok).toBe(true);
    expect(classifyExtensionSender({ id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}/src/ui/options/index.html`, frameId: 0 }, RUNTIME_ID).ok).toBe(true);

    // Reject spoofed options in non-zero frame or non-extension tab URL, and reject popup hosted in a tab
    expect(classifyExtensionSender({ ...OPTIONS_TAB, frameId: 2 }, RUNTIME_ID).ok).toBe(false);
    expect(classifyExtensionSender({ ...OPTIONS_TAB, tab: { id: 42, url: "https://chat.zalo.me/" } }, RUNTIME_ID).ok).toBe(false);
    expect(classifyExtensionSender({ id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}/src/ui/popup/index.html`, frameId: 0, tab: { id: 9, url: `chrome-extension://${RUNTIME_ID}/src/ui/popup/index.html` } }, RUNTIME_ID).ok).toBe(false);

    const { orchestrator, seedKey } = createEnv(() => 10_000, async () => ({ ok: true, status: "found", confidence: 0.9, belowThreshold: false, draft: DRAFT, groundingScore: 1, attemptsUsed: 1, latencyMs: 5 }));
    await seedKey();
    expect((await orchestrator.handleMessage({ version: 1, type: "GET_EXTENSION_STATUS", activeChatId: null }, OPTIONS_TAB)).ok).toBe(true);
    expect((await orchestrator.handleMessage({ version: 1, type: "TEST_GEMINI_CONNECTION" }, OPTIONS_TAB)).ok).toBe(true);
    expect((await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, OPTIONS_TAB)).ok).toBe(true);
    expect((await orchestrator.handleMessage({ version: 1, type: "EXTRACT_MANUAL", requestId: "r-opt", text: "Mai 10h họp", referenceTimeISO: "2026-12-09T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh" }, OPTIONS_TAB)).ok).toBe(false);
  });

  it("reaps stale (>30s) Extracting records to Failed/SW_RESTARTED on SW boot while preserving fresh Extracting records and unblocking re-extraction (B2)", async () => {
    let extractCalls = 0;
    const { session, orchestrator, seedKey } = createEnv(() => 100_000, async () => {
      extractCalls += 1;
      return { ok: true, status: "found", confidence: 0.92, belowThreshold: false, draft: DRAFT, groundingScore: 1, attemptsUsed: 1, latencyMs: 6 };
    });
    await seedKey();
    await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    await orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-boot", label: "Boot", enabled: true }, POPUP);

    const msg = { sourceMessageId: "m-stale-1", chatId: "chat-boot", text: "Mai 10h họp kỹ thuật tại P401", timestampMs: 50_000 };
    const pre = await prepareAutomaticExtraction({ chatId: "chat-boot", messages: [msg] });
    expect(pre.shouldExtract).toBe(true);
    if (!pre.shouldExtract) return;

    await session.set({
      [STORAGE_KEYS.SUGGESTIONS]: {
        schemaVersion: "1.0.0",
        items: [
          {
            suggestionId: "sug-stale", fingerprint: pre.latestMessageIdentity.fingerprint, origin: "automatic",
            tabId: 1, chatId: "chat-boot", draftRevision: 0, state: "Extracting", confidence: null, draft: null,
            failure: null, calendarEventId: null, htmlLink: null, createdAt: 49_000, updatedAt: 50_000
          },
          {
            suggestionId: "sug-fresh", fingerprint: "fp-fresh-1", origin: "automatic",
            tabId: 1, chatId: "chat-boot", draftRevision: 0, state: "Extracting", confidence: null, draft: null,
            failure: null, calendarEventId: null, htmlLink: null, createdAt: 90_000, updatedAt: 90_000
          }
        ]
      }
    });

    await orchestrator.triggerBootReconciliation();
    const afterBoot = (await session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS] as SuggestionQueueStore;
    const staleRec = afterBoot.items.find((x) => x.suggestionId === "sug-stale");
    const freshRec = afterBoot.items.find((x) => x.suggestionId === "sug-fresh");
    expect(staleRec?.state).toBe("Failed");
    expect(staleRec?.failure).toEqual({ kind: "extraction", code: "SW_RESTARTED", retryable: true, attemptsUsed: 0, failedAt: 100_000 });
    expect(freshRec?.state).toBe("Extracting");

    const retry = await orchestrator.handleMessage({
      version: 1, type: "EXTRACT_AUTOMATIC", requestId: "r-reextract", chatId: "chat-boot",
      messages: [msg], referenceTimeISO: "2026-12-09T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    }, TAB_1);
    expect(retry.ok && (retry.data as { status: string }).status === "suggested").toBe(true);
    expect(extractCalls).toBe(1);
  });

  it("aborts and discards in-flight automatic extractions on watched_chats wipe and opt-out toggle without aborting manual_input, and prevents consent/opt-in TOCTOU (B3)", async () => {
    const broadcasts: ContentPushMessage[] = [];
    const tabMessenger: TabPushMessenger = { sendToTab: async () => undefined, broadcastToZaloTabs: async (m) => { broadcasts.push(m); } };
    const gates: Array<{ aborted: boolean; release: () => void; started: Promise<void>; markStarted: () => void }> = [];
    const nextGate = () => {
      let markStarted: () => void = () => undefined;
      let release: () => void = () => undefined;
      const started = new Promise<void>((r) => { markStarted = r; });
      const done = new Promise<void>((r) => { release = r; });
      const entry = { aborted: false, release, started, markStarted, done };
      gates.push(entry);
      return entry;
    };
    let idx = 0;
    const gAutoA = nextGate();
    const gManual = nextGate();
    const gAutoB = nextGate();

    const { local, session, orchestrator, seedKey } = createEnv(() => 200_000, async (req) => {
      const current = [gAutoA, gManual, gAutoB][idx++]!;
      req.signal?.addEventListener("abort", () => { current.aborted = true; });
      current.markStarted();
      await current.done;
      return { ok: true, status: "found", confidence: 0.93, belowThreshold: false, draft: DRAFT, groundingScore: 1, attemptsUsed: 1, latencyMs: 8 };
    }, tabMessenger);
    await seedKey();
    await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    await orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-A", label: "A", enabled: true }, POPUP);

    const pAutoA = orchestrator.handleMessage({
      version: 1, type: "EXTRACT_AUTOMATIC", requestId: "r-a", chatId: "chat-A",
      messages: [{ sourceMessageId: "ma1", chatId: "chat-A", text: "Mai 10h họp kỹ thuật tại P401", timestampMs: 200_000 }],
      referenceTimeISO: "2026-12-09T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    }, TAB_1);
    await gAutoA.started;
    const pManual = orchestrator.handleMessage({
      version: 1, type: "EXTRACT_MANUAL", requestId: "r-m", text: "Mai 10h họp kỹ thuật tại P401",
      referenceTimeISO: "2026-12-09T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    }, POPUP);
    await gManual.started;

    // CLEAR_LOCAL_DATA("watched_chats") aborts automatic chat-A, broadcasts CLEAR_SUGGESTIONS, keeps manual_input alive
    expect((await orchestrator.handleMessage({ version: 1, type: "CLEAR_LOCAL_DATA", scope: "watched_chats" }, POPUP)).ok).toBe(true);
    expect(gAutoA.aborted).toBe(true);
    expect(gManual.aborted).toBe(false);
    expect(broadcasts).toEqual([{ type: "CLEAR_SUGGESTIONS" }]);
    gAutoA.release();
    gManual.release();
    expect(await pAutoA).toEqual({ ok: true, data: { status: "skipped" } });
    const manualRes = await pManual;
    expect(manualRes.ok && (manualRes.data as { status: string }).status === "suggested").toBe(true);
    const qAfterWipe = (await session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS] as SuggestionQueueStore;
    expect(qAfterWipe.items.some((x) => x.chatId === "chat-A" && x.state === "Suggested")).toBe(false);

    // TOGGLE_CHAT_OPT_IN(enabled: false) mid-flight aborts & discards chat-B
    await orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-B", label: "B", enabled: true }, POPUP);
    const pAutoB = orchestrator.handleMessage({
      version: 1, type: "EXTRACT_AUTOMATIC", requestId: "r-b", chatId: "chat-B",
      messages: [{ sourceMessageId: "mb1", chatId: "chat-B", text: "Mai 10h họp kỹ thuật tại P401", timestampMs: 200_000 }],
      referenceTimeISO: "2026-12-09T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    }, TAB_1);
    await gAutoB.started;
    expect((await orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-B", label: "B", enabled: false }, POPUP)).ok).toBe(true);
    expect(gAutoB.aborted).toBe(true);
    gAutoB.release();
    expect(await pAutoB).toEqual({ ok: true, data: { status: "skipped" } });
    const qAfterOptOut = (await session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS] as SuggestionQueueStore;
    expect(qAfterOptOut.items.some((x) => x.chatId === "chat-B" && x.state === "Suggested")).toBe(false);

    // Concurrent consent revocation vs opt-in toggle preserves invariant: if !consent.granted -> chat-C cannot be enabled
    await Promise.all([
      orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: false, acknowledgedTermsVersion: "rev3" }, POPUP),
      orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-C", label: "C", enabled: true }, POPUP)
    ]);
    const finalConsent = (await local.get(STORAGE_KEYS.CONSENT))[STORAGE_KEYS.CONSENT] as ConsentRecord;
    const finalWatched = (await local.get(STORAGE_KEYS.WATCHED_CHATS))[STORAGE_KEYS.WATCHED_CHATS] as WatchedChatsStore | undefined;
    expect(finalConsent.granted).toBe(false);
    expect(finalWatched?.chats["chat-C"]?.enabled === true).toBe(false);
  });
});
