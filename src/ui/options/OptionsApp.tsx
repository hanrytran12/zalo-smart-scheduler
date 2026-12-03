import { useEffect, useState } from "react";
import { APPROVED_HOST_ORIGINS, assertAllowedGeminiEndpoint } from "../../domain/endpoint-allowlist.js";
import type { PublicExtensionStatus } from "../../domain/messages.js";
import {
  DEFAULT_DURATION_MINUTES,
  MAX_DEFAULT_DURATION_MINUTES,
  MIN_DEFAULT_DURATION_MINUTES
} from "../../domain/schemas.js";
import {
  GEMINI_PRIVACY_DISCLOSURE,
  TERMS_VERSION,
  type ExtensionUiBridge,
  type SafeSettingsSummary
} from "../shared/runtime-bridge.js";

export interface OptionsAppProps {
  readonly bridge: ExtensionUiBridge;
}

const DEFAULT_MODEL = "gemini-2.5-flash";

export function OptionsApp({ bridge }: OptionsAppProps) {
  const [summary, setSummary] = useState<SafeSettingsSummary>({
    hasGeminiKey: false,
    model: DEFAULT_MODEL,
    defaultDurationMinutes: DEFAULT_DURATION_MINUTES
  });
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [modelInput, setModelInput] = useState(DEFAULT_MODEL);
  const [durationInput, setDurationInput] = useState(String(DEFAULT_DURATION_MINUTES));
  const [consentGranted, setConsentGranted] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    let ignore = false;
    void (async () => {
      try {
        const [loaded, statusRes] = await Promise.all([
          bridge.readSettingsSummary(),
          bridge.sendMessage<PublicExtensionStatus>({ version: 1, type: "GET_EXTENSION_STATUS", activeChatId: null })
        ]);
        if (ignore) return;
        setSummary(loaded);
        setModelInput(loaded.model);
        setDurationInput(String(loaded.defaultDurationMinutes));
        if (statusRes.ok) setConsentGranted(statusRes.data.consentGranted);
      } catch {
        if (!ignore) setNotice("Không thể tải cấu hình bảo mật (Storage barrier chưa sẵn sàng).");
      }
    })();
    return () => { ignore = true; };
  }, [bridge]);

  const handleSaveSettings = async (): Promise<void> => {
    const trimmedDuration = durationInput.trim();
    const duration = /^\d+$/.test(trimmedDuration) ? Number(trimmedDuration) : Number.NaN;
    if (!Number.isInteger(duration) || duration < MIN_DEFAULT_DURATION_MINUTES || duration > MAX_DEFAULT_DURATION_MINUTES) {
      setNotice(`Thời lượng mặc định phải từ ${MIN_DEFAULT_DURATION_MINUTES} đến ${MAX_DEFAULT_DURATION_MINUTES} phút.`);
      return;
    }
    const trimmedModel = modelInput.trim();
    try {
      assertAllowedGeminiEndpoint(`${APPROVED_HOST_ORIGINS.geminiApi}/v1beta/models/${trimmedModel}:generateContent`);
    } catch {
      setNotice("Tên model Gemini không hợp lệ.");
      return;
    }
    try {
      const next = await bridge.updateSettings({
        ...(apiKeyInput.trim().length > 0 ? { geminiApiKey: apiKeyInput.trim() } : {}),
        model: trimmedModel,
        defaultDurationMinutes: duration
      });
      setSummary(next);
      setApiKeyInput("");
      setNotice("Đã lưu cấu hình BYOK an toàn.");
    } catch {
      setNotice("Lưu cấu hình thất bại.");
    }
  };

  const handleClearKey = async (): Promise<void> => {
    try {
      const next = await bridge.updateSettings({ geminiApiKey: "" });
      setSummary(next);
      setApiKeyInput("");
      setNotice("Đã xóa Gemini API Key khỏi lưu trữ cục bộ.");
    } catch {
      setNotice("Không thể xóa API Key.");
    }
  };

  const handleTestConnection = async (): Promise<void> => {
    setTesting(true);
    setNotice(null);
    try {
      const res = await bridge.sendMessage<{ readonly ok: boolean; readonly message?: string }>({
        version: 1, type: "TEST_GEMINI_CONNECTION"
      });
      if (!res.ok) {
        setNotice(res.error.message);
      } else {
        setNotice(res.data.ok ? "Kết nối Gemini API thành công." : (res.data.message ?? "Kiểm tra kết nối thất bại."));
      }
    } finally {
      setTesting(false);
    }
  };

  const handleConsentToggle = async (granted: boolean): Promise<void> => {
    const res = await bridge.sendMessage<{ readonly granted: boolean; readonly externalSideEffectNotice?: string }>({
      version: 1, type: "SET_CONSENT", granted, acknowledgedTermsVersion: TERMS_VERSION
    });
    if (res.ok) {
      setConsentGranted(res.data.granted);
      if (!granted) {
        setSummary({ hasGeminiKey: false, model: DEFAULT_MODEL, defaultDurationMinutes: DEFAULT_DURATION_MINUTES });
        setModelInput(DEFAULT_MODEL);
        setDurationInput(String(DEFAULT_DURATION_MINUTES));
        setApiKeyInput("");
        setNotice(
          res.data.externalSideEffectNotice === "local_cancelled_external_requests_may_still_complete"
            ? "Đã thu hồi đồng ý và xóa dữ liệu cục bộ (lưu ý: yêu cầu đã gửi ra Google có thể vẫn hoàn tất)."
            : "Đã thu hồi đồng ý và xóa dữ liệu cục bộ."
        );
      } else {
        setNotice("Đã xác nhận đồng ý xử lý dữ liệu.");
      }
    } else {
      setNotice(res.error.message);
    }
  };

  return (
    <main>
      <h1>Zalo Smart Scheduler — Cài đặt BYOK</h1>

      <section aria-label="Cấu hình Gemini API">
        <p>Trạng thái API Key: {summary.hasGeminiKey ? "Đã lưu (TRUSTED_CONTEXTS)" : "Chưa cấu hình"}</p>
        <label htmlFor="zss-api-key">Gemini API Key mới (BYOK)</label>
        <input
          id="zss-api-key" type="password" autoComplete="off" value={apiKeyInput}
          onChange={(e) => setApiKeyInput(e.target.value)} placeholder="Nhập Gemini API Key..."
        />
        <label htmlFor="zss-model">Gemini Model</label>
        <input id="zss-model" type="text" value={modelInput} onChange={(e) => setModelInput(e.target.value)} />
        <label htmlFor="zss-duration">Thời lượng sự kiện mặc định (phút, 15–480)</label>
        <input
          id="zss-duration" type="number" min={MIN_DEFAULT_DURATION_MINUTES} max={MAX_DEFAULT_DURATION_MINUTES}
          value={durationInput} onChange={(e) => setDurationInput(e.target.value)}
        />
        <div>
          <button type="button" onClick={() => { void handleSaveSettings(); }}>Lưu cấu hình</button>
          <button type="button" disabled={!summary.hasGeminiKey} onClick={() => { void handleClearKey(); }}>Xóa API Key</button>
          <button type="button" disabled={testing || !summary.hasGeminiKey} onClick={() => { void handleTestConnection(); }}>
            {testing ? "Đang kiểm tra..." : "Kiểm tra kết nối Gemini"}
          </button>
        </div>
      </section>

      <section aria-label="Quyền riêng tư và Điều khoản Gemini">
        <h2>{GEMINI_PRIVACY_DISCLOSURE.title}</h2>
        <p>{GEMINI_PRIVACY_DISCLOSURE.summary}</p>
        <p>{GEMINI_PRIVACY_DISCLOSURE.unpaidWarning}</p>
        <p>{GEMINI_PRIVACY_DISCLOSURE.paidRecommendation}</p>
        <p>{GEMINI_PRIVACY_DISCLOSURE.revokeNotice}</p>
        <button type="button" onClick={() => { void handleConsentToggle(!consentGranted); }}>
          {consentGranted ? "Thu hồi đồng ý & Xóa dữ liệu" : "Đồng ý điều khoản xử lý dữ liệu"}
        </button>
      </section>

      {notice !== null && <p role="status">{notice}</p>}
    </main>
  );
}
