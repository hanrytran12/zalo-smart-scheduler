import { useEffect, useState } from "react";
import { normalizeActiveChatContext, type NormalizedActiveChatContext } from "../../domain/conversation-identity.js";
import type { PublicExtensionStatus } from "../../domain/messages.js";
import { BrandCalendarIcon, ChatRadarIcon, GearIcon, ShieldIcon, TrashIcon } from "../shared/Icons.js";
import { GEMINI_PRIVACY_DISCLOSURE, TERMS_VERSION, type ExtensionUiBridge } from "../shared/runtime-bridge.js";

export interface PopupAppProps {
  readonly bridge: ExtensionUiBridge;
  readonly fallbackOffset?: string;
}

function openExtensionOptions(): void {
  if (typeof chrome !== "undefined" && typeof chrome.runtime?.openOptionsPage === "function") {
    void chrome.runtime.openOptionsPage();
  }
}

export function PopupApp({ bridge }: PopupAppProps) {
  const [status, setStatus] = useState<PublicExtensionStatus | null>(null);
  const [activeChat, setActiveChat] = useState<NormalizedActiveChatContext | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const verifiedChatId = activeChat?.identityStatus === "verified" ? activeChat.chatId : null;

  const refreshStatus = async (chatId: string | null): Promise<void> => {
    const res = await bridge.sendMessage<PublicExtensionStatus>({ version: 1, type: "GET_EXTENSION_STATUS", activeChatId: chatId });
    if (res.ok) setStatus(res.data); else setNotice(res.error.message);
  };

  useEffect(() => {
    let ignore = false;
    void (async () => {
      try {
        const normalized = normalizeActiveChatContext(await bridge.getActiveChatContext());
        if (ignore) return;
        setActiveChat(normalized);
        const chatId = normalized?.identityStatus === "verified" ? normalized.chatId : null;
        const res = await bridge.sendMessage<PublicExtensionStatus>({ version: 1, type: "GET_EXTENSION_STATUS", activeChatId: chatId });
        if (ignore) return;
        if (res.ok) setStatus(res.data); else setNotice(res.error.message);
      } finally {
        if (!ignore) setLoading(false);
      }
    })();
    return () => { ignore = true; };
  }, [bridge]);

  const handleGrantConsent = async (): Promise<void> => {
    if (!consentChecked) return;
    const res = await bridge.sendMessage<{ readonly granted: boolean }>({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: TERMS_VERSION });
    setNotice(res.ok ? "Đã bật quyền xử lý dữ liệu." : res.error.message);
    await refreshStatus(verifiedChatId);
  };

  const handleRevokeConsent = async (): Promise<void> => {
    const res = await bridge.sendMessage<{ readonly granted: boolean; readonly externalSideEffectNotice?: string }>({
      version: 1, type: "SET_CONSENT", granted: false, acknowledgedTermsVersion: TERMS_VERSION
    });
    if (res.ok) {
      setConsentChecked(false);
      setNotice(
        res.data.externalSideEffectNotice === "local_cancelled_external_requests_may_still_complete"
          ? "Đã thu hồi đồng ý và xóa dữ liệu cục bộ (lưu ý: yêu cầu đã gửi ra Google có thể vẫn hoàn tất)."
          : "Đã thu hồi đồng ý và xóa toàn bộ dữ liệu cục bộ."
      );
    } else setNotice(res.error.message);
    await refreshStatus(verifiedChatId);
  };

  const handleToggleChat = async (): Promise<void> => {
    if (activeChat === null || activeChat.identityStatus !== "verified" || status === null || !status.consentGranted) return;
    const nextEnabled = !status.activeChatOptedIn;
    const res = await bridge.sendMessage<unknown>({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: activeChat.chatId, label: activeChat.label, enabled: nextEnabled });
    setNotice(res.ok ? (nextEnabled ? `Đã bật theo dõi chat "${activeChat.label}".` : `Đã tắt theo dõi chat "${activeChat.label}".`) : res.error.message);
    await refreshStatus(activeChat.chatId);
  };

  const handleAuthAction = async (type: "AUTH_CONNECT" | "AUTH_DISCONNECT"): Promise<void> => {
    const res = await bridge.sendMessage<{ readonly connected?: boolean }>({ version: 1, type });
    if (!res.ok) setNotice(res.error.message);
    else if (type === "AUTH_CONNECT") setNotice(res.data?.connected === true ? "Đã kết nối Google Calendar (đã xác minh)." : "Chưa xác minh được tài khoản Google Calendar.");
    else setNotice("Đã ngắt kết nối Google Calendar.");
    await refreshStatus(verifiedChatId);
  };

  const handleClearData = async (scope: "history" | "watched_chats" | "credentials" | "factory_reset"): Promise<void> => {
    const res = await bridge.sendMessage<{ readonly unknownOutcomeWriteIds?: readonly string[] }>({ version: 1, type: "CLEAR_LOCAL_DATA", scope });
    const unknownCount = res.ok ? (res.data?.unknownOutcomeWriteIds?.length ?? 0) : 0;
    setNotice(
      !res.ok ? res.error.message
        : unknownCount > 0 ? `Đã xóa dữ liệu phạm vi: ${scope} (lưu ý: ${unknownCount} yêu cầu Calendar đang gửi có thể vẫn hoàn tất).`
          : `Đã xóa dữ liệu phạm vi: ${scope}.`
    );
    await refreshStatus(verifiedChatId);
  };

  return (
    <main className="zss-popup">
      <header className="zss-header">
        <div className="zss-brand-row">
          <span className="zss-brand-badge"><BrandCalendarIcon /></span>
          <div>
            <h1>Zalo Smart Scheduler</h1>
            <p className="zss-header-sub">Trợ lý tạo lịch Calendar • BYOK</p>
          </div>
        </div>
        <button className="zss-icon-btn" type="button" onClick={openExtensionOptions}><GearIcon />Cài đặt</button>
      </header>

      {notice !== null && <p className="zss-notice" role="status">{notice}</p>}
      {loading && <p className="zss-loading-pill">Đang tải trạng thái...</p>}

      {status !== null && (
        <section className="zss-card" aria-label="Trạng thái tiện ích">
          <h2 className="zss-card-title"><ShieldIcon />Trạng thái kết nối</h2>
          <div className="zss-status-list">
            <p className="zss-status-row"><span className="zss-status-key">Gemini API Key: </span><span className={status.hasGeminiKey ? "zss-badge zss-badge-ok" : "zss-badge zss-badge-warn"}>{status.hasGeminiKey ? "Đã cấu hình" : "Chưa cấu hình"}</span></p>
            <p className="zss-status-row"><span className="zss-status-key">Google Calendar: </span><span className={status.googleConnected ? "zss-badge zss-badge-ok" : "zss-badge zss-badge-warn"}>{status.googleConnected ? "Đã kết nối (verified)" : `Chưa xác minh (${status.accountBindingStatus})`}</span></p>
            <p className="zss-status-row"><span className="zss-status-key">Tự động phát hiện: </span><span className={status.consentGranted ? "zss-badge zss-badge-info" : "zss-badge zss-badge-warn"}>{status.consentGranted ? "Sẵn sàng theo từng chat" : "TẮT mặc định (cần đồng ý)"}</span></p>
          </div>
          <div className="zss-btn-row">
            <button className={status.googleConnected ? "zss-btn zss-btn-secondary zss-btn-sm" : "zss-btn zss-btn-primary zss-btn-sm"} type="button" onClick={() => { void handleAuthAction("AUTH_CONNECT"); }}>Kết nối Google</button>
            <button className="zss-btn zss-btn-secondary zss-btn-sm" type="button" onClick={() => { void handleAuthAction("AUTH_DISCONNECT"); }}>Ngắt kết nối Google</button>
          </div>
        </section>
      )}

      {activeChat !== null && (
        <section className="zss-card zss-chat-card" aria-label="Theo dõi đoạn chat hiện tại">
          <h2 className="zss-card-title"><ChatRadarIcon />Theo dõi đoạn chat</h2>
          <p className="zss-chat-name">Đoạn chat hiện tại: {activeChat.label}</p>
          {activeChat.identityStatus === "unresolved" ? (
            <>
              <p className="zss-disclosure-warn" role="note">
                Chưa xác định được ID hội thoại ổn định — tự động phát hiện đã tắt để tránh nhầm đoạn chat. Hãy bôi đen tin nhắn rồi chuột phải vùng trống chọn &quot;Tạo lịch từ đoạn bôi đen&quot;.
              </p>
              <button className="zss-btn zss-btn-secondary zss-btn-block" type="button" disabled>Không thể bật tự động theo dõi</button>
            </>
          ) : (
            <button className={status?.activeChatOptedIn ? "zss-btn zss-btn-secondary zss-btn-block" : "zss-btn zss-btn-primary zss-btn-block"} type="button" disabled={!status?.consentGranted} onClick={() => { void handleToggleChat(); }}>
              {status?.activeChatOptedIn ? "Tắt theo dõi đoạn chat này" : "Bật theo dõi đoạn chat này"}
            </button>
          )}
        </section>
      )}

      <section className="zss-card" aria-label="Đồng ý xử lý dữ liệu">
        <h2 className="zss-card-title"><ShieldIcon />{GEMINI_PRIVACY_DISCLOSURE.title}</h2>
        <div className="zss-disclosure">
          <p>{GEMINI_PRIVACY_DISCLOSURE.summary}</p>
          <p className="zss-disclosure-warn">{GEMINI_PRIVACY_DISCLOSURE.unpaidWarning}</p>
          <p>{GEMINI_PRIVACY_DISCLOSURE.paidRecommendation}</p>
        </div>
        {status?.consentGranted ? (
          <button className="zss-btn zss-btn-danger zss-btn-block" type="button" onClick={() => { void handleRevokeConsent(); }}>Thu hồi đồng ý &amp; Xóa dữ liệu</button>
        ) : (
          <div>
            <label className="zss-check-box">
              <input type="checkbox" checked={consentChecked} onChange={(e) => setConsentChecked(e.target.checked)} />
              <span>Tôi đã đọc điều khoản Gemini Paid/Unpaid và đồng ý gửi văn bản đã lọc ẩn dữ liệu nhạy cảm</span>
            </label>
            <button className="zss-btn zss-btn-primary zss-btn-block" type="button" disabled={!consentChecked} onClick={() => { void handleGrantConsent(); }}>Đồng ý &amp; Kích hoạt</button>
          </div>
        )}
      </section>

      <section className="zss-card" aria-label="Quản lý dữ liệu cục bộ">
        <h2 className="zss-card-title"><TrashIcon />Xóa dữ liệu cục bộ</h2>
        <div className="zss-wipe-grid">
          <button className="zss-btn zss-btn-secondary zss-btn-sm" type="button" onClick={() => { void handleClearData("history"); }}>Xóa lịch sử</button>
          <button className="zss-btn zss-btn-secondary zss-btn-sm" type="button" onClick={() => { void handleClearData("watched_chats"); }}>Xóa danh sách chat</button>
          <button className="zss-btn zss-btn-secondary zss-btn-sm" type="button" onClick={() => { void handleClearData("credentials"); }}>Xóa khóa &amp; ngắt kết nối</button>
          <button className="zss-btn zss-btn-danger zss-btn-sm" type="button" onClick={() => { void handleClearData("factory_reset"); }}>Đặt lại toàn bộ</button>
        </div>
      </section>
    </main>
  );
}
