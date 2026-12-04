import { useEffect, useState } from "react";
import type { ContentCalendarSaveReply, ContentExtractionReply } from "../../content/content-controller.js";
import {
  buildCompleteDraftFromEdits, extractInitialEditValues, getLocalIsoOffset, type DraftEditValues
} from "../../content/suggestion-queue.js";
import { isAllowedCalendarLinkUrl } from "../../domain/endpoint-allowlist.js";
import type { EventDraft } from "../../domain/schemas.js";
import { SparkEditIcon } from "../shared/Icons.js";
import type { ExtensionUiBridge } from "../shared/runtime-bridge.js";

export interface ManualInputPanelProps {
  readonly bridge: ExtensionUiBridge;
  readonly consentGranted: boolean;
  readonly fallbackOffset?: string;
}

interface PendingManualReview {
  readonly suggestionId: string;
  readonly draftRevision: number;
  readonly draft: EventDraft;
  readonly edits: DraftEditValues;
  readonly ambiguityResolved: boolean;
}

function nowReferenceIso(offset: string): string {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(offset);
  const offMin = m ? (m[1] === "+" ? 1 : -1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  const d = new Date(Date.now() + offMin * 60_000);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}${offset}`;
}

export function ManualInputPanel({ bridge, consentGranted, fallbackOffset }: ManualInputPanelProps) {
  const offset = fallbackOffset ?? getLocalIsoOffset();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [safeCalendarLink, setSafeCalendarLink] = useState<{ readonly url: string; readonly label: string } | null>(null);
  const [review, setReview] = useState<PendingManualReview | null>(null);

  useEffect(() => {
    let ignore = false;
    void bridge.readManualDraft().then((restored) => { if (!ignore && restored.length > 0) setText(restored); }).catch(() => undefined);
    return () => { ignore = true; };
  }, [bridge]);

  const handleTextChange = (nextText: string): void => { setText(nextText); void bridge.saveManualDraft(nextText).catch(() => undefined); };

  const handleExtract = async (): Promise<void> => {
    const trimmed = text.trim();
    if (trimmed.length === 0 || !consentGranted) return;
    setBusy(true); setStatusMessage(null); setSafeCalendarLink(null);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Ho_Chi_Minh";
      const res = await bridge.sendMessage<ContentExtractionReply>({
        version: 1, type: "EXTRACT_MANUAL", requestId: `manual_${Date.now()}`,
        text: trimmed.slice(0, 1500), referenceTimeISO: nowReferenceIso(offset), timezone: tz
      });
      if (!res.ok) { setStatusMessage(res.error.message); return; }
      if (res.data.status !== "suggested" || res.data.draft === undefined || res.data.suggestionId === undefined) {
        setStatusMessage("Không phát hiện lịch hẹn rõ ràng trong đoạn văn bản.");
        return;
      }
      setReview({
        suggestionId: res.data.suggestionId, draftRevision: res.data.draftRevision ?? 0,
        draft: res.data.draft, edits: extractInitialEditValues(res.data.draft),
        ambiguityResolved: res.data.draft.status !== "ambiguous" || res.data.draft.missingFields.length === 0
      });
    } finally { setBusy(false); }
  };

  const assembled = review !== null ? buildCompleteDraftFromEdits(review.draft, review.edits, offset) : null;
  const canSave = consentGranted && review !== null && review.ambiguityResolved && assembled?.ok === true && !busy;

  const handleSave = async (): Promise<void> => {
    if (!canSave || review === null || assembled === null || !assembled.ok) return;
    setBusy(true); setStatusMessage(null);
    try {
      const res = await bridge.sendMessage<ContentCalendarSaveReply>({
        version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: review.suggestionId,
        draftRevision: review.draftRevision, expectedChatId: null, draft: assembled.draft
      });
      if (!res.ok) { setStatusMessage(res.error.message); return; }
      if (res.data.saved !== false && !res.data.errorMessage) {
        setStatusMessage("Đã lưu sự kiện vào Google Calendar.");
        if (typeof res.data.htmlLink === "string" && isAllowedCalendarLinkUrl(res.data.htmlLink)) {
          setSafeCalendarLink({ url: res.data.htmlLink, label: "Mở sự kiện trên Google Calendar" });
        }
        setReview(null); setText("");
        await bridge.clearManualDraft().catch(() => undefined);
        return;
      }
      setStatusMessage(res.data.errorMessage ?? "Không thể lưu trực tiếp; vui lòng dùng đường dẫn tạo lịch dự phòng.");
      if (typeof res.data.fallbackTemplateUrl === "string" && isAllowedCalendarLinkUrl(res.data.fallbackTemplateUrl)) {
        setSafeCalendarLink({ url: res.data.fallbackTemplateUrl, label: "Mở Google Calendar Template URL" });
      }
    } finally { setBusy(false); }
  };

  const updateEdit = (key: keyof DraftEditValues, value: string): void => {
    setReview((prev) => {
      if (prev === null) return null;
      const needsAmPm = prev.draft.missingFields.includes("amPm");
      const resolvedByEdit = needsAmPm ? key === "startTime" || key === "endTime" : key === "startTime" || key === "endTime" || key === "date";
      return { ...prev, edits: { ...prev.edits, [key]: value }, ambiguityResolved: prev.ambiguityResolved || resolvedByEdit };
    });
  };

  return (
    <section className="zss-card" aria-label="Nhập thủ công tạo lịch">
      <h2 className="zss-card-title"><SparkEditIcon />Nhập thủ công (Failsafe)</h2>
      <div className="zss-field">
        <label className="zss-label" htmlFor="zss-manual-text">Dán đoạn tin nhắn Zalo cần tạo lịch</label>
        <textarea id="zss-manual-text" className="zss-textarea" rows={3} maxLength={1500} value={text} onChange={(e) => handleTextChange(e.target.value)} placeholder="Ví dụ: Chiều mai 15h họp dự án tại phòng B2" />
      </div>
      <div style={{ marginTop: "10px" }}>
        <button className="zss-btn zss-btn-primary zss-btn-block" type="button" disabled={busy || !consentGranted || text.trim().length === 0} onClick={() => { void handleExtract(); }}>
          {busy ? "Đang trích xuất..." : "Trích xuất lịch hẹn"}
        </button>
      </div>

      {review !== null && (
        <div className="zss-review-box" role="region" aria-label="Xem lại lịch hẹn">
          {review.draft.status === "ambiguous" && (
            <p className="zss-alert" role="alert">{review.draft.ambiguityNote ?? "Thông tin thời gian chưa rõ"} ({review.draft.missingFields.join(", ")})</p>
          )}
          <label className="zss-field"><span className="zss-label">Tiêu đề</span><input className="zss-input" name="title" value={review.edits.title} onChange={(e) => updateEdit("title", e.target.value)} /></label>
          <label className="zss-field"><span className="zss-label">Ngày</span><input className="zss-input" name="date" type="date" value={review.edits.date} onChange={(e) => updateEdit("date", e.target.value)} /></label>
          <div className="zss-grid-2">
            <label className="zss-field"><span className="zss-label">Bắt đầu</span><input className="zss-input" name="startTime" type="time" value={review.edits.startTime} onChange={(e) => updateEdit("startTime", e.target.value)} /></label>
            <label className="zss-field"><span className="zss-label">Kết thúc</span><input className="zss-input" name="endTime" type="time" value={review.edits.endTime} onChange={(e) => updateEdit("endTime", e.target.value)} /></label>
          </div>
          <label className="zss-field"><span className="zss-label">Địa điểm</span><input className="zss-input" name="location" value={review.edits.location} onChange={(e) => updateEdit("location", e.target.value)} /></label>
          {!review.ambiguityResolved && assembled?.ok === true && (
            <button className="zss-btn zss-btn-secondary zss-btn-sm" type="button" onClick={() => setReview((p) => (p === null ? null : { ...p, ambiguityResolved: true }))}>
              Xác nhận giờ đã đúng
            </button>
          )}
          <button className="zss-btn zss-btn-primary zss-btn-block" type="button" disabled={!canSave} onClick={() => { void handleSave(); }}>Lưu Calendar</button>
        </div>
      )}

      {statusMessage !== null && <p className="zss-notice" style={{ marginTop: "10px" }} role="status">{statusMessage}</p>}
      {safeCalendarLink !== null && (
        <a className="zss-link-pill" href={safeCalendarLink.url} target="_blank" rel="noopener noreferrer">{safeCalendarLink.label}</a>
      )}
    </section>
  );
}
