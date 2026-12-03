import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../src/domain/schemas.js";
import {
  buildSingleChatContextWindow,
  buildStableMessageIdentity,
  CrossChatMixingError,
  MAX_CONTEXT_CHARS,
  MAX_CONTEXT_MESSAGES,
  SingleChatWindowBuffer
} from "../src/prefilter/context-window.js";
import {
  prepareAutomaticExtraction,
  prepareContextMenuExtraction,
  prepareManualExtraction
} from "../src/prefilter/pipeline.js";

describe("local-prefilter single-chat context window and pipeline", () => {
  it("fails closed on cross-chat mixing and keeps SingleChatWindowBuffer isolated per chatId without empty-bucket leaks", async () => {
    const mixed: ChatMessage[] = [
      { chatId: "chat-a", text: "mai 7h họp nhé", timestampMs: 1_700_000_000_000 },
      { chatId: "chat-b", text: "thôi dời sang 8h30", timestampMs: 1_700_000_010_000 }
    ];

    expect(() => buildSingleChatContextWindow("chat-a", mixed)).toThrow(CrossChatMixingError);
    await expect(
      prepareAutomaticExtraction({ chatId: "chat-a", messages: mixed })
    ).rejects.toThrow(CrossChatMixingError);

    const buffer = new SingleChatWindowBuffer();
    expect(buffer.push({ chatId: "empty-chat", text: "   \n\t ", timestampMs: 500 }).messages).toHaveLength(0);
    buffer.push({ chatId: "chat-a", text: "mai 7h họp nhé", timestampMs: 1_700_000_000_000 });
    buffer.push({ chatId: "chat-b", text: "chuyển khoản 500k", timestampMs: 1_700_000_005_000 });
    buffer.push({ chatId: "chat-a", text: "dời sang 8h30 đi", timestampMs: 1_700_000_010_000 });

    const winA = buffer.getWindow("chat-a");
    const winB = buffer.getWindow("chat-b");
    expect(winA.messages.every((m) => m.chatId === "chat-a")).toBe(true);
    expect(winA.messages.map((m) => m.text)).toEqual(["mai 7h họp nhé", "dời sang 8h30 đi"]);
    expect(winB.messages.every((m) => m.chatId === "chat-b")).toBe(true);
    expect(winB.messages.map((m) => m.text)).toEqual(["chuyển khoản 500k"]);
  });

  it("enforces <= 5 messages and <= 1,500 chars, handles padded/whitespace sourceMessageId, and avoids splitting UTF-16 surrogate pairs", async () => {
    const many: ChatMessage[] = [
      { sourceMessageId: "id-1", chatId: "chat-1", text: "tin 1", timestampMs: 1000 },
      { sourceMessageId: " id-2 ", chatId: "chat-1", text: "tin 2 old", timestampMs: 2000 },
      { sourceMessageId: "id-2", chatId: "chat-1", text: "tin 2 edited", timestampMs: 2500 },
      { sourceMessageId: "id-3", chatId: "chat-1", text: "tin 3", timestampMs: 3000 },
      { sourceMessageId: "id-4", chatId: "chat-1", text: "tin 4", timestampMs: 4000 },
      { sourceMessageId: "id-5", chatId: "chat-1", text: "tin 5", timestampMs: 5000 },
      { sourceMessageId: "id-6", chatId: "chat-1", text: "tin 6", timestampMs: 6000 }
    ];

    const res = buildSingleChatContextWindow("chat-1", many);
    expect(res.messages.length).toBe(MAX_CONTEXT_MESSAGES);
    expect(res.truncated).toBe(true);
    expect(res.messages.map((m) => m.text)).toEqual([
      "tin 2 edited",
      "tin 3",
      "tin 4",
      "tin 5",
      "tin 6"
    ]);

    // Whitespace-only sourceMessageId must NOT collide and drop distinct messages.
    const blankIds: ChatMessage[] = [
      { sourceMessageId: "   ", chatId: "chat-4", text: "mai 7h họp nhé", timestampMs: 1000 },
      { sourceMessageId: "   ", chatId: "chat-4", text: "thôi 8h30 đi", timestampMs: 2000 }
    ];
    const blankAuto = await prepareAutomaticExtraction({ chatId: "chat-4", messages: blankIds });
    expect(blankAuto.shouldExtract).toBe(true);
    if (blankAuto.shouldExtract) {
      expect(blankAuto.messages).toHaveLength(2);
    }

    // Surrogate-safe slicing when emoji straddles index 1499..1500.
    const emojiBoundary = `${"a".repeat(1499)}📅x`;
    const emojiWin = buildSingleChatContextWindow("chat-1", [
      { chatId: "chat-1", text: emojiBoundary, timestampMs: 1000 }
    ]);
    const text = emojiWin.messages[0]?.text ?? "";
    expect(text.length).toBe(1499);
    const lastUnit = text.charCodeAt(text.length - 1);
    expect(lastUnit < 0xd800 || lastUnit > 0xdbff).toBe(true);

    const charHeavy: ChatMessage[] = [
      { chatId: "chat-1", text: "a".repeat(800), timestampMs: 1000 },
      { chatId: "chat-1", text: "b".repeat(800), timestampMs: 2000 },
      { chatId: "chat-1", text: "c".repeat(600), timestampMs: 3000 }
    ];
    const bounded = buildSingleChatContextWindow("chat-1", charHeavy);
    expect(bounded.combinedChars).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
    expect(bounded.messages.map((m) => m.text.length)).toEqual([800, 600]);
  });

  it("tracks stable sourceMessageId vs minute-bucket fallback and bypasses intent filter only on direct sources", async () => {
    const withStable = await buildStableMessageIdentity({
      sourceMessageId: "zalo-msg-42",
      chatId: "chat-1",
      text: "mai 7h họp",
      timestampMs: 1_700_000_000_000
    });
    expect(withStable.strategy).toBe("stable_id");

    const withFallback = await buildStableMessageIdentity({
      chatId: "chat-1",
      text: "mai 7h họp",
      timestampMs: 1_700_000_000_000
    });
    expect(withFallback.strategy).toBe("minute_bucket_fallback");
    expect(withFallback.fingerprint).not.toBe(withStable.fingerprint);

    const autoSkipped = await prepareAutomaticExtraction({
      chatId: "chat-1",
      messages: [{ chatId: "chat-1", text: "ok bạn nhé", timestampMs: 1_700_000_000_000 }]
    });
    expect(autoSkipped.shouldExtract).toBe(false);

    const menuDirect = prepareContextMenuExtraction("nhắc nhẹ không có giờ giấc rõ");
    expect(menuDirect.shouldExtract).toBe(true);
    expect(prepareContextMenuExtraction("   ").shouldExtract).toBe(false);

    const manualDirect = prepareManualExtraction("họp nhanh đầu tuần");
    expect(manualDirect.shouldExtract).toBe(true);
    expect(prepareManualExtraction("\n\t ").shouldExtract).toBe(false);
  });
});
