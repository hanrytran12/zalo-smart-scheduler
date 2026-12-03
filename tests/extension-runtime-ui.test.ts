// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { ExtensionRequest, ExtensionResponse, PublicExtensionStatus } from "../src/domain/messages.js";
import type { EventDraft } from "../src/domain/schemas.js";
import { OptionsApp } from "../src/ui/options/OptionsApp.js";
import { PopupApp } from "../src/ui/popup/PopupApp.js";
import type { ExtensionUiBridge, SafeSettingsSummary } from "../src/ui/shared/runtime-bridge.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let activeRoot: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(async () => {
  if (activeRoot !== null) {
    await act(async () => { activeRoot?.unmount(); });
    activeRoot = null;
  }
  container?.remove();
  container = null;
});

function createMockBridge(initial?: { consent?: boolean; draft?: string; saveReturnsFallback?: boolean }) {
  let consentGranted = initial?.consent ?? false;
  let activeChatOptedIn = false;
  let manualDraft = initial?.draft ?? "";
  let summary: SafeSettingsSummary = { hasGeminiKey: false, model: "gemini-2.5-flash", defaultDurationMinutes: 60 };
  const sent: ExtensionRequest[] = [];

  const bridge: ExtensionUiBridge = {
    async sendMessage<T>(req: ExtensionRequest): Promise<ExtensionResponse<T>> {
      sent.push(req);
      if (req.type === "GET_EXTENSION_STATUS") {
        const st: PublicExtensionStatus = {
          hasGeminiKey: summary.hasGeminiKey, googleConnected: false, consentGranted,
          accountBindingStatus: "unverified", activeChatOptedIn
        };
        return { ok: true, data: st as unknown as T };
      }
      if (req.type === "SET_CONSENT") {
        consentGranted = req.granted;
        if (!req.granted) { activeChatOptedIn = false; manualDraft = ""; summary = { ...summary, hasGeminiKey: false }; }
        return { ok: true, data: { granted: consentGranted } as unknown as T };
      }
      if (req.type === "TOGGLE_CHAT_OPT_IN") {
        activeChatOptedIn = req.enabled;
        return { ok: true, data: { enabled: req.enabled } as unknown as T };
      }
      if (req.type === "EXTRACT_MANUAL") {
        const draft: EventDraft = {
          status: "ambiguous", title: "Họp nhóm", startISO: null, endISO: null, location: null,
          partialTemporal: { knownDateISO: "2026-12-10", knownTime24h: null, meridiemHint: "pm" },
          missingFields: ["startTime", "endTime"], ambiguityNote: "Thiếu giờ cụ thể", sourceSnippet: req.text
        };
        return { ok: true, data: { status: "suggested", suggestionId: "sug-man-1", draftRevision: 0, origin: "manual_input", chatId: null, draft, confidence: 0.8 } as unknown as T };
      }
      if (req.type === "CREATE_CALENDAR_EVENT") {
        if (initial?.saveReturnsFallback) {
          return {
            ok: true,
            data: {
              saved: false, errorMessage: "Cần xác thực Google",
              fallbackTemplateUrl: "https://calendar.google.com/calendar/render?action=TEMPLATE&text=Hop&dates=20261210T080000Z%2F20261210T090000Z"
            } as unknown as T
          };
        }
        return { ok: true, data: { saved: true, htmlLink: "https://calendar.google.com/calendar/event?eid=ok" } as unknown as T };
      }
      if (req.type === "TEST_GEMINI_CONNECTION") return { ok: true, data: { ok: true, model: summary.model, latencyMs: 12 } as unknown as T };
      return { ok: true, data: {} as unknown as T };
    },
    async readSettingsSummary() { return summary; },
    async updateSettings(patch) {
      summary = {
        hasGeminiKey: patch.geminiApiKey !== undefined ? patch.geminiApiKey.trim().length > 0 : summary.hasGeminiKey,
        model: patch.model ?? summary.model,
        defaultDurationMinutes: patch.defaultDurationMinutes ?? summary.defaultDurationMinutes
      };
      return summary;
    },
    async readManualDraft() { return manualDraft; },
    async saveManualDraft(t) { manualDraft = t; },
    async clearManualDraft() { manualDraft = ""; },
    async getActiveChatContext() { return { chatId: "chat-zalo-1", label: "Nhóm Sản Phẩm" }; }
  };
  return { bridge, sent, getDraft: () => manualDraft };
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("extension-runtime: React 19 Popup (Consent, Opt-In, Manual Draft Recovery, Wipe) & Options UI", () => {
  it("enforces Popup consent gate with Paid/Unpaid disclosure, per-chat opt-in gating, and scoped data wipe", async () => {
    const { bridge, sent } = createMockBridge({ consent: false });
    container = document.createElement("div");
    document.body.appendChild(container);
    activeRoot = createRoot(container);

    await act(async () => { activeRoot!.render(createElement(StrictMode, null, createElement(PopupApp, { bridge, fallbackOffset: "+07:00" }))); });
    expect(container.textContent).toContain("Unpaid Services");
    expect(container.textContent).toContain("TẮT mặc định");

    const optInBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Bật theo dõi"))!;
    expect(optInBtn.disabled).toBe(true);

    const checkbox = container.querySelector<HTMLInputElement>("input[type='checkbox']")!;
    const grantBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Đồng ý & Kích hoạt"))!;
    expect(grantBtn.disabled).toBe(true);
    await act(async () => { checkbox.click(); });
    expect(grantBtn.disabled).toBe(false);
    await act(async () => { grantBtn.click(); });

    const optInAfter = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Bật theo dõi"))!;
    expect(optInAfter.disabled).toBe(false);
    await act(async () => { optInAfter.click(); });
    expect(sent.some((r) => r.type === "TOGGLE_CHAT_OPT_IN" && r.enabled)).toBe(true);

    const clearHistBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Xóa lịch sử")!;
    await act(async () => { clearHistBtn.click(); });
    expect(sent.some((r) => r.type === "CLEAR_LOCAL_DATA" && r.scope === "history")).toBe(true);
  });

  it("recovers Manual Input draft across Popup reopen, disables Save until ambiguous draft completed, and renders safe UTC Template URL fallback", async () => {
    const { bridge, getDraft } = createMockBridge({ consent: true, saveReturnsFallback: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    activeRoot = createRoot(container);

    await act(async () => { activeRoot!.render(createElement(StrictMode, null, createElement(PopupApp, { bridge, fallbackOffset: "+07:00" }))); });
    const textarea = container.querySelector<HTMLTextAreaElement>("#zss-manual-text")!;
    await act(async () => { setNativeValue(textarea, "Chiều mai họp nhóm"); });
    expect(getDraft()).toBe("Chiều mai họp nhóm");

    // Simulate Popup close and reopen -> draft recovered automatically
    await act(async () => { activeRoot!.unmount(); });
    activeRoot = createRoot(container);
    await act(async () => { activeRoot!.render(createElement(StrictMode, null, createElement(PopupApp, { bridge, fallbackOffset: "+07:00" }))); });
    expect(container.querySelector<HTMLTextAreaElement>("#zss-manual-text")?.value).toBe("Chiều mai họp nhóm");

    const extractBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Trích xuất"))!;
    await act(async () => { extractBtn.click(); });

    const saveBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Lưu Calendar")!;
    expect(saveBtn.disabled).toBe(true);
    await act(async () => {
      setNativeValue(container!.querySelector<HTMLInputElement>("input[name='startTime']")!, "15:00");
      setNativeValue(container!.querySelector<HTMLInputElement>("input[name='endTime']")!, "16:00");
    });
    expect(saveBtn.disabled).toBe(false);
    await act(async () => { saveBtn.click(); });

    const fallbackLink = container.querySelector<HTMLAnchorElement>("a[href*='calendar.google.com/calendar/render']");
    expect(fallbackLink).not.toBeNull();
    expect(fallbackLink?.href).toContain("action=TEMPLATE");
  });

  it("saves BYOK API key without rendering raw key, tests Gemini connection, and displays Privacy/Paid-Unpaid disclosure in OptionsApp", async () => {
    const { bridge, sent } = createMockBridge({ consent: false });
    container = document.createElement("div");
    document.body.appendChild(container);
    activeRoot = createRoot(container);

    await act(async () => { activeRoot!.render(createElement(StrictMode, null, createElement(OptionsApp, { bridge }))); });
    expect(container.textContent).toContain("Unpaid Services");
    expect(container.textContent).toContain("BYOK KHÔNG phải xử lý hoàn toàn cục bộ");

    const keyInput = container.querySelector<HTMLInputElement>("#zss-api-key")!;
    expect(keyInput.type).toBe("password");
    await act(async () => { setNativeValue(keyInput, "AIzaTestByokSecret9999"); });
    const saveBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Lưu cấu hình")!;
    await act(async () => { saveBtn.click(); });

    expect(keyInput.value).toBe("");
    expect(container.textContent).toContain("Đã lưu (TRUSTED_CONTEXTS)");
    expect(container.textContent).not.toContain("AIzaTestByokSecret9999");

    const testBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Kiểm tra kết nối"))!;
    await act(async () => { testBtn.click(); });
    expect(sent.some((r) => r.type === "TEST_GEMINI_CONNECTION")).toBe(true);
    expect(container.textContent).toContain("Kết nối Gemini API thành công.");
  });
});
