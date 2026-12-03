import { describe, expect, it } from "vitest";
import { SingleChatWindowBuffer } from "../src/prefilter/context-window.js";
import {
  prepareAutomaticExtraction,
  prepareContextMenuExtraction,
  prepareManualExtraction
} from "../src/prefilter/pipeline.js";
import { redactSensitiveText } from "../src/prefilter/redactor.js";

describe("local-prefilter mandatory sensitive data redactor", () => {
  it("masks OTPs, hyphenated/alphanumeric and bracketed credentials/tokens without backtracking leaks, and provider/JWT tokens", async () => {
    const meetingLeaks = [
      { text: "mai 9h họp phòng 201 nhé, mật khẩu Wi-Fi: OfficeWifi@2026", secret: "OfficeWifi@2026", label: "Wi-Fi:" },
      { text: "mai 9h họp nhé, mật khẩu wifi 5G: Office5G@2026", secret: "Office5G@2026", label: "wifi 5G:" },
      { text: "mai 9h họp nhé, pass wifi 5G: Office5G@2026", secret: "Office5G@2026", label: "wifi 5G:" },
      { text: "mai 9h họp nhé, mật khẩu e-mail: MailSecret@99", secret: "MailSecret@99", label: "e-mail:" },
      { text: "mai 9h họp nhé, mật khẩu Office365: O365Pass!23", secret: "O365Pass!23", label: "Office365:" },
      { text: "mai 9h họp nhé, mật khẩu wifi tầng 2: Tang2@2026", secret: "Tang2@2026", label: "tầng 2:" },
      { text: "mai 9h họp nhé, mật khẩu phòng 2: Room2Pass!9", secret: "Room2Pass!9", label: "phòng 2:" },
      { text: "mai 9h họp nhé, password admin1: Admin1@2026", secret: "Admin1@2026", label: "admin1:" },
      { text: "mai 9h họp zoom nhé, pass phòng họp zoom: 889900", secret: "889900", label: "phòng họp zoom:" },
      { text: "mai 9h họp nhé (pass wifi HomeWifi88)", secret: "HomeWifi88", label: "(pass wifi [REDACTED_CREDENTIAL])" },
      { text: "mai 9h họp nhé (mk là Pass@2026)", secret: "Pass@2026", label: "(mk là [REDACTED_CREDENTIAL])" },
      { text: "mai 9h họp nhé (pass Admin@999)", secret: "Admin@999", label: "(pass [REDACTED_CREDENTIAL])" },
      { text: "mai 9h họp nhé (mk zalo là Zalo@2026)", secret: "Zalo@2026", label: "(mk zalo là [REDACTED_CREDENTIAL])" },
      { text: "mai 9h họp nhé [mk là Pass@2026]", secret: "Pass@2026", label: "[mk là [REDACTED_CREDENTIAL]]" },
      { text: "mai 9h họp nhé (mật khẩu wifi 5G Office5G@2026)", secret: "Office5G@2026", label: "(mật khẩu wifi 5G [REDACTED_CREDENTIAL])" },
      { text: "mai 9h họp nhé (password phòng 2 Room2Pass!9)", secret: "Room2Pass!9", label: "(password phòng 2 [REDACTED_CREDENTIAL])" }
    ];

    for (const item of meetingLeaks) {
      const auto = await prepareAutomaticExtraction({
        chatId: "chat-sec",
        messages: [{ chatId: "chat-sec", text: item.text, timestampMs: 1000 }]
      });
      expect(auto.shouldExtract).toBe(true);
      if (auto.shouldExtract) {
        const out = auto.messages[0]?.text ?? "";
        expect(out, `Leaked ${item.secret}`).not.toContain(item.secret);
        expect(out, `Corrupted label ${item.label}`).toContain(item.label);
        expect(redactSensitiveText(out).redactionCount).toBe(0);
      }
    }

    const sample = [
      "Mã OTP là: 482910, Mã OTP: 482 910, OTP: 482-910, OTP của em là 482911, mã otp của mình: 482912 và 654321 là mã xác nhận.",
      "O\u200BTP: 991122 | O\u00ADTP: 334455 | O\u2060TP: 556677",
      "mật khẩu gmail: Abc@1234 | mật khẩu zalo: Zalo@2026 | mật khẩu tài khoản ngân hàng: Vcb@2026 | mật khẩu của sếp là: SepPass99",
      "mk là Pass@2026 | mk zalo là Zalo@2026 | pass wifi là Home@2026 | pin là 4829 | mã pin thẻ 4828 | pass wifi HomeWifi88 | pass Admin@999 | PIN 4827",
      "api key gemini 2: MyGeminiKey123 | api key của mình là: MyApiKey1234 | token đăng nhập: MyTok1234 | client secret: ClientSec999",
      "AIzaSyDemoKeyValue1234567890- ok | Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.signaturepart123-"
    ].join(" ; ");

    const res = redactSensitiveText(sample);
    expect(res.categories).toEqual(expect.arrayContaining(["otp", "credential", "token"]));
    for (const secret of [
      "482910", "482 910", "482-910", "482911", "482912", "654321", "991122", "334455", "556677",
      "Abc@1234", "Zalo@2026", "Vcb@2026", "SepPass99", "Pass@2026", "Home@2026", "4829", "4828",
      "HomeWifi88", "Admin@999", "4827", "MyGeminiKey123", "MyApiKey1234", "MyTok1234",
      "ClientSec999", "AIzaSyDemo", "eyJhbGci"
    ]) {
      expect(res.redactedText, `Secret leaked: ${secret}`).not.toContain(secret);
    }
    expect(res.redactedText).toContain("[REDACTED_TOKEN] ok");

    const single = redactSensitiveText("mật khẩu mới của mình là: NewPass@2026");
    expect(single.redactedText).toBe("mật khẩu mới của mình là: [REDACTED_CREDENTIAL]");
    expect(single.redactionCount).toBe(1);
    expect(redactSensitiveText(single.redactedText).redactionCount).toBe(0);
  });

  it("preserves Vietnamese mk-verb-la, HH:MM clock times, ISO timestamps, and pin percentages while masking 9-19 digit accounts", async () => {
    const mkSchedules = [
      "mk chắc là 8h30 mới tới họp",
      "mk tưởng là thứ 5 họp chứ",
      "mk thấy lịch là thứ 5 họp nhé",
      "mk đoán là chiều nay họp",
      "mk nghe là thứ 6 review đồ án",
      "mk xác nhận là 10h họp nhé",
      "mk nghĩ là mai 9h họp nhé",
      "mk nhớ là 8h30 sáng mai họp",
      "mk hẹn là 10h sáng mai nhé",
      "mk chốt là 15h chiều nay họp",
      "mk đồng ý là 8h sáng mai họp",
      "mk họp là 7h30 mai nhé",
      "mk bảo là 14h chiều mai họp",
      "mk tính là 19h tối nay đi ăn",
      "mk báo là 9h sáng mai họp nhé",
      "mk 10h đến họp nhé",
      "mk 7pm gặp nhau nhé",
      "mk 8g30 sáng mai có mặt",
      "mk 7h30 mai họp nhé",
      "mk 15:30 mai họp nhé",
      "mk 15:30 họp nhé",
      "mk họp 15:30 nhé",
      "mk lúc 09:00 đến họp nhé",
      "mk dời sang 14:30 đi",
      "mk đặt lịch 16:45 nhé",
      "pin sạc tới 15:30 họp nhé",
      "gửi mật khẩu lúc 15:30 họp nhé",
      "nhớ đổi password lúc 09:00 sáng mai",
      "mk họp 2026-12-15T15:30:00+07:00 nhé",
      "mk hẹn 2026-12-15 15:30 nhé"
    ];
    for (const msg of mkSchedules) {
      const auto = await prepareAutomaticExtraction({
        chatId: "chat-mk",
        messages: [{ chatId: "chat-mk", text: msg, timestampMs: 1000 }]
      });
      expect(auto.shouldExtract, `Dropped valid schedule: ${msg}`).toBe(true);
      if (auto.shouldExtract) {
        expect(auto.redactionCount, `False positive redaction on: ${msg}`).toBe(0);
        expect(auto.messages[0]?.text).toBe(msg);
      }
    }

    const followUp = await prepareAutomaticExtraction({
      chatId: "chat-mk",
      messages: [
        { chatId: "chat-mk", text: "mai họp lúc mấy giờ?", timestampMs: 1000 },
        { chatId: "chat-mk", text: "mk 15:30", timestampMs: 2000 }
      ]
    });
    expect(followUp.shouldExtract).toBe(true);
    if (followUp.shouldExtract) {
      expect(followUp.redactionCount).toBe(0);
      expect(followUp.messages[1]?.text).toBe("mk 15:30");
    }

    const safeText =
      "password reset 2026-12-15T09:00:00+07:00 | token expires 2026-12-15T09:00:00+07:00 | " +
      "2026-12-15T07:00:00+07:00 và 2026-12-15 07:00 và 1111 2222 3333 4444 5555. " +
      "pass 100k nhé, pin 20% thôi, pin máy là 15% rồi, pin còn là 20% thôi, mk ở phòng 302.";
    expect(redactSensitiveText(safeText).redactionCount).toBe(0);

    const bankCases = [
      { text: "thứ 5 1903 4567 8901 23 họp xong chuyển tiền ăn trưa nhé", leak: "1903", keep: "thứ 5" },
      { text: "T6 4111 2222 3333 4444 15:30 họp nhé", leak: "4111", keep: "15:30" },
      { text: "lúc 7h30 1903 4567 8901 23", leak: "1903", keep: "7h30" },
      { text: "STK1 1234 5678 9012.", leak: "1234", keep: "STK1" },
      { text: "ngày 15/12 1234 5678 9012 chuyển khoản nhé", leak: "1234", keep: "15/12" },
      { text: "STK:123456789012 Thẻ:4111-2222-3333-4444. 19034567890123-TCB VCB-987654321098 1234\u00AD5678\u00AD9012", leak: "123456789012", keep: "TCB" }
    ];
    for (const c of bankCases) {
      const res = redactSensitiveText(c.text);
      expect(res.redactedText, `Leaked on: ${c.text}`).not.toContain(c.leak);
      expect(res.redactedText, `Corrupted ${c.keep} on: ${c.text}`).toContain(c.keep);
    }
  });

  it("enforces mandatory idempotent redaction before 1,500-char truncation across SingleChatWindowBuffer and all 3 sources", async () => {
    const buf = new SingleChatWindowBuffer();
    const cases = [
      { chatId: "c1", text: `${"a".repeat(1470)} mai 7h họp AIzaSyBoundaryLeakTest1234567890abcd`, leak: "AIzaSy" },
      { chatId: "c2", text: `${"a".repeat(1480)} mai 7h họp 123456789012`, leak: "12345678" },
      { chatId: "c3", text: `${"a".repeat(1470)} mai 7h họp nhé 482910 là mã OTP`, leak: "482910" },
      { chatId: "c4", text: `${"a".repeat(1485)} mật khẩu: SuperSecret999`, leak: "SuperSecret" }
    ];

    for (const item of cases) {
      const pushed = buf.push({ chatId: item.chatId, text: item.text, timestampMs: 1000 });
      expect(pushed.redactionCount).toBeGreaterThanOrEqual(1);
      expect(pushed.messages[0]?.text).not.toContain(item.leak);
      expect(buf.getWindow(item.chatId).redactionCount).toBe(0);
    }

    const menuRes = prepareContextMenuExtraction(`${"a".repeat(1485)} AIzaSyBoundaryLeakTest1234567890abcd`);
    expect(menuRes.shouldExtract && !menuRes.redactedText.includes("AIzaSy")).toBe(true);
    const manualRes = prepareManualExtraction("OTP của em là 778899 và pass phòng họp zoom: 889900");
    expect(manualRes.shouldExtract && !manualRes.redactedText.includes("778899") && !manualRes.redactedText.includes("889900")).toBe(true);
  });
});
