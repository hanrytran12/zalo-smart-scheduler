import { describe, expect, it } from "vitest";
import { PublicExtensionStatusSchema, parseExtensionRequest } from "../src/domain/messages.js";

describe("domain strict discriminated-union MV3 messages", () => {
  it("parses valid automatic extraction requests and rejects spoofed source flags", () => {
    const valid = parseExtensionRequest({
      version: 1,
      type: "EXTRACT_AUTOMATIC",
      requestId: "req-1",
      chatId: "chat-1",
      messages: [{ chatId: "chat-1", text: "mai 7h họp", timestampMs: 1_700_000_000_000 }],
      referenceTimeISO: "2026-12-03T20:00:00+07:00",
      timezone: "Asia/Ho_Chi_Minh"
    });
    expect(valid.ok).toBe(true);

    const spoofed = parseExtensionRequest({
      version: 1,
      type: "EXTRACT_AUTOMATIC",
      source: "context_menu",
      requestId: "req-2",
      chatId: "chat-1",
      messages: [{ chatId: "chat-1", text: "mai 7h họp", timestampMs: 1_700_000_000_000 }],
      referenceTimeISO: "2026-12-03T20:00:00+07:00",
      timezone: "Asia/Ho_Chi_Minh"
    });
    expect(spoofed.ok).toBe(false);
  });

  it("rejects cross-chat message mixing and combined context over 1,500 characters", () => {
    const crossChat = parseExtensionRequest({
      version: 1,
      type: "EXTRACT_AUTOMATIC",
      requestId: "req-3",
      chatId: "chat-1",
      messages: [
        { chatId: "chat-1", text: "mai 7h họp", timestampMs: 1_700_000_000_000 },
        { chatId: "chat-other", text: "dời sang 8h", timestampMs: 1_700_000_001_000 }
      ],
      referenceTimeISO: "2026-12-03T20:00:00+07:00",
      timezone: "Asia/Ho_Chi_Minh"
    });
    expect(crossChat.ok).toBe(false);

    const oversized = parseExtensionRequest({
      version: 1,
      type: "EXTRACT_AUTOMATIC",
      requestId: "req-4",
      chatId: "chat-1",
      messages: [
        { chatId: "chat-1", text: "a".repeat(900), timestampMs: 1_700_000_000_000 },
        { chatId: "chat-1", text: "b".repeat(700), timestampMs: 1_700_000_001_000 }
      ],
      referenceTimeISO: "2026-12-03T20:00:00+07:00",
      timezone: "Asia/Ho_Chi_Minh"
    });
    expect(oversized.ok).toBe(false);
  });

  it("safely rejects impossible calendar dates in CREATE_CALENDAR_EVENT without throwing and forbids credentials in status", () => {
    const badDateWrite = parseExtensionRequest({
      version: 1,
      type: "CREATE_CALENDAR_EVENT",
      suggestionId: "sug-1",
      draftRevision: 1,
      expectedChatId: "chat-1",
      draft: {
        title: "Họp",
        startISO: "2026-02-29T09:00:00+07:00",
        endISO: "2026-02-29T10:00:00+07:00",
        location: null,
        sourceSnippet: "họp",
        missingFields: []
      }
    });
    expect(badDateWrite.ok).toBe(false);
    if (!badDateWrite.ok) {
      expect(badDateWrite.error.code).toBe("INVALID_PAYLOAD");
    }

    const leakedStatus = PublicExtensionStatusSchema.safeParse({
      hasGeminiKey: true,
      googleConnected: true,
      consentGranted: true,
      accountBindingStatus: "verified",
      activeChatOptedIn: false,
      geminiApiKey: "AIzaSyntheticForbiddenKey"
    });
    expect(leakedStatus.success).toBe(false);
  });
});
