import { useEffect, useState } from "react";
import type { PublicExtensionStatus } from "../../domain/messages.js";
import {
  GEMINI_PRIVACY_DISCLOSURE,
  TERMS_VERSION,
  type ExtensionUiBridge
} from "../shared/runtime-bridge.js";
import { ManualInputPanel } from "./ManualInputPanel.js";

export interface PopupAppProps {
  readonly bridge: ExtensionUiBridge;
  readonly fallbackOffset?: string;
}

export function PopupApp({ bridge, fallbackOffset }: PopupAppProps) {
  const [status, setStatus] = useState<PublicExtensionStatus | null>(null);
  const [activeChat, setActiveChat] = useState<{ readonly chatId: string; readonly label: string } | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [clearEpoch, setClearEpoch] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshStatus = async (chatId: string | null): Promise<void> => {
    const res = await bridge.sendMessage<PublicExtensionStatus>({
      version: 1, type: "GET_EXTENSION_STATUS", activeChatId: chatId
    });
    if (res.ok) {
      setStatus(res.data);
    } else {
      setNotice(res.error.message);
    }
  };

  useEffect(() => {
    let ignore = false;
    void (async () => {
      try {
        const chat = await bridge.getActiveChatContext();
        if (ignore) return;
        setActiveChat(chat);
        const res = await bridge.sendMessage<PublicExtensionStatus>({
          version: 1, type: "GET_EXTENSION_STATUS", activeChatId: chat?.chatId ?? null
        });
        if (ignore) return;
        if (res.ok) setStatus(res.data);
        else setNotice(res.error.message);
      } finally {
        if (!ignore) setLoading(false);
      }
    })();
    return () => { ignore = true; };
  }, [bridge]);

  const handleGrantConsent = async (): Promise<void> => {
    if (!consentChecked) return;
    const res = await bridge.sendMessage<{ readonly granted: boolean }>({
      version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: TERMS_VERSION
    });
    setNotice(res.ok ? "Đã bật quyền xử lý dữ liệu." : res.error.message);
    await refreshStatus(activeChat?.chatId ?? null);
  };

  const handleRevokeConsent = async (): Promise<void> => {
    const res = await bridge.sendMessage<{ readonly granted: boolean; readonly externalSideEffectNotice?: string }>({
      version: 1, type: "SET_CONSENT", granted: false, acknowledgedTermsVersion: TERMS_VERSION
    });
    if (res.ok) {
      setConsentChecked(false);
      setClearEpoch((n) => n + 1);
      setNotice(
        res.data.externalSideEffectNotice === "local_cancelled_external_requests_may_still_complete"
          ? "Đã thu hồi đồng ý và xóa dữ liệu cục bộ (lưu ý: yêu cầu đã gửi ra Google có thể vẫn hoàn tất)."
          : "Đã thu hồi đồng ý và xóa toàn bộ dữ liệu cục bộ."
      );
    } else {
      setNotice(res.error.message);
    }
    await refreshStatus(activeChat?.chatId ?? null);
  };

  const handleToggleChat = async (): Promise<void> => {
    if (activeChat === null || status === null || !status.consentGranted) return;
    const nextEnabled = !status.activeChatOptedIn;
    const res = await bridge.sendMessage<unknown>({
      version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: activeChat.chatId, label: activeChat.label, enabled: nextEnabled
    });
    setNotice(res.ok ? (nextEnabled ? `Đã bật theo dõi chat "${activeChat.label}".` : `Đã tắt theo dõi chat "${activeChat.label}".`) : res.error.message);
    await refreshStatus(activeChat.chatId);
  };

  const handleAuthAction = async (type: "AUTH_CONNECT" | "AUTH_DISCONNECT"): Promise<void> => {
    const res = await bridge.sendMessage<{ readonly connected?: boolean }>({ version: 1, type });
    if (!res.ok) {
      setNotice(res.error.message);
    } else if (type === "AUTH_CONNECT") {
      setNotice(res.data?.connected === true ? "Đã kết nối Google Calendar (đã xác minh)." : "Chưa xác minh được tài khoản Google Calendar.");
    } else {
      setNotice("Đã ngắt kết nối Google Calendar.");
    }
    await refreshStatus(activeChat?.chatId ?? null);
  };

  const handleClearData = async (scope: "history" | "watched_chats" | "credentials" | "factory_reset"): Promise<void> => {
    const res = await bridge.sendMessage<{ readonly unknownOutcomeWriteIds?: readonly string[] }>({ version: 1, type: "CLEAR_LOCAL_DATA", scope });
    if (res.ok && scope !== "watched_chats") setClearEpoch((n) => n + 1);
    const unknownCount = res.ok ? (res.data?.unknownOutcomeWriteIds?.length ?? 0) : 0;
    setNotice(
      !res.ok
        ? res.error.message
        : unknownCount > 0
          ? `Đã xóa dữ liệu phạm vi: ${scope} (lưu ý: ${unknownCount} yêu cầu Calendar đang gửi có thể vẫn hoàn tất).`
          : `Đã xóa dữ liệu phạm vi: ${scope}.`
    );
    await refreshStatus(activeChat?.chatId ?? null);
  };

  return (
    <main>
      <h1>Zalo Smart Scheduler</h1>
      {loading && <p>Đang tải trạng thái...</p>}
      {status !== null && (
        <section aria-label="Trạng thái tiện ích">
          <p>Gemini API Key: {status.hasGeminiKey ? "Đã cấu hình" : "Chưa cấu hình"}</p>
          <p>Google Calendar: {status.googleConnected ? "Đã kết nối (verified)" : `Chưa xác minh (${status.accountBindingStatus})`}</p>
          <p>Tự động phát hiện: {status.consentGranted ? "Sẵn sàng theo từng chat" : "TẮT mặc định (cần đồng ý)"}</p>
          <div>
            <button type="button" onClick={() => { void handleAuthAction("AUTH_CONNECT"); }}>Kết nối Google</button>
            <button type="button" onClick={() => { void handleAuthAction("AUTH_DISCONNECT"); }}>Ngắt kết nối Google</button>
          </div>
        </section>
      )}

      <section aria-label="Đồng ý xử lý dữ liệu">
        <h2>{GEMINI_PRIVACY_DISCLOSURE.title}</h2>
        <p>{GEMINI_PRIVACY_DISCLOSURE.summary}</p>
        <p>{GEMINI_PRIVACY_DISCLOSURE.unpaidWarning}</p>
        <p>{GEMINI_PRIVACY_DISCLOSURE.paidRecommendation}</p>
        {status?.consentGranted ? (
          <button type="button" onClick={() => { void handleRevokeConsent(); }}>Thu hồi đồng ý &amp; Xóa dữ liệu</button>
        ) : (
          <div>
            <label>
              <input type="checkbox" checked={consentChecked} onChange={(e) => setConsentChecked(e.target.checked)} />
              Tôi đã đọc điều khoản Gemini Paid/Unpaid và đồng ý gửi văn bản đã lọc ẩn dữ liệu nhạy cảm
            </label>
            <button type="button" disabled={!consentChecked} onClick={() => { void handleGrantConsent(); }}>
              Đồng ý &amp; Kích hoạt
            </button>
          </div>
        )}
      </section>

      {activeChat !== null && (
        <section aria-label="Theo dõi đoạn chat hiện tại">
          <p>Đoạn chat hiện tại: {activeChat.label}</p>
          <button type="button" disabled={!status?.consentGranted} onClick={() => { void handleToggleChat(); }}>
            {status?.activeChatOptedIn ? "Tắt theo dõi đoạn chat này" : "Bật theo dõi đoạn chat này"}
          </button>
        </section>
      )}

      <ManualInputPanel key={clearEpoch} bridge={bridge} consentGranted={status?.consentGranted === true} fallbackOffset={fallbackOffset} />

      <section aria-label="Quản lý dữ liệu cục bộ">
        <h2>Xóa dữ liệu cục bộ</h2>
        <button type="button" onClick={() => { void handleClearData("history"); }}>Xóa lịch sử</button>
        <button type="button" onClick={() => { void handleClearData("watched_chats"); }}>Xóa danh sách chat</button>
        <button type="button" onClick={() => { void handleClearData("credentials"); }}>Xóa khóa &amp; ngắt kết nối</button>
        <button type="button" onClick={() => { void handleClearData("factory_reset"); }}>Đặt lại toàn bộ</button>
      </section>

      {notice !== null && <p role="status">{notice}</p>}
    </main>
  );
}
