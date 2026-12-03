import { isAllowedCalendarLinkUrl } from "../domain/endpoint-allowlist.js";
import type { DraftEditValues, QueuedSuggestionItem } from "./suggestion-queue.js";

export const CARD_HOST_ID = "zss-floating-host";

export const CARD_STYLES = [
  ":host{all:initial;position:fixed;right:20px;bottom:20px;z-index:2147483647;font-family:system-ui,-apple-system,sans-serif}",
  ".card{width:320px;background:#fff;color:#111827;border:1px solid #d1d5db;border-radius:12px;box-shadow:0 10px 25px rgba(0,0,0,.15);padding:12px;font-size:13px}",
  ".hdr{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-weight:600}",
  ".nav{display:flex;gap:4px;align-items:center}.warn{background:#fef3c7;color:#92400e;padding:6px 8px;border-radius:6px;margin-bottom:8px;font-size:12px}",
  ".fld{display:flex;flex-direction:column;gap:2px;margin-bottom:6px}.row{display:flex;gap:6px}.row .fld{flex:1}",
  "label{font-size:11px;color:#4b5563}input{border:1px solid #d1d5db;border-radius:6px;padding:4px 6px;font-size:12px}",
  ".snip{font-size:11px;color:#4b5563;background:#f3f4f6;padding:6px;border-radius:6px;margin:6px 0;white-space:pre-wrap;word-break:break-word}",
  ".acts{display:flex;justify-content:flex-end;gap:6px;margin-top:8px}",
  "button{border:1px solid #d1d5db;background:#fff;border-radius:6px;padding:5px 10px;cursor:pointer;font-size:12px}",
  "button.primary{background:#2563eb;color:#fff;border-color:#2563eb}button:disabled{opacity:.45;cursor:not-allowed}",
  ".status{font-size:12px;margin-top:6px}.link{color:#2563eb;text-decoration:underline;font-size:12px;display:inline-block;margin-top:4px}"
].join("");

export function createLabeledInput(
  doc: Document,
  key: keyof DraftEditValues,
  labelText: string,
  inputType: string,
  value: string,
  onValueChange: (nextVal: string) => void
): HTMLDivElement {
  const wrap = doc.createElement("div");
  wrap.className = "fld";
  const lbl = doc.createElement("label");
  lbl.textContent = labelText;
  const input = doc.createElement("input");
  input.name = key;
  input.type = inputType;
  input.value = value;
  const onEdit = (): void => onValueChange(input.value);
  input.addEventListener("input", onEdit);
  input.addEventListener("change", onEdit);
  wrap.append(lbl, input);
  return wrap;
}

export function createActionButton(
  doc: Document,
  action: string,
  text: string,
  onClick: (event: MouseEvent) => void,
  opts?: { readonly primary?: boolean; readonly disabled?: boolean }
): HTMLButtonElement {
  const btn = doc.createElement("button");
  btn.type = "button";
  btn.setAttribute("data-action", action);
  if (opts?.primary) btn.className = "primary";
  if (opts?.disabled) btn.disabled = true;
  btn.textContent = text;
  btn.addEventListener("click", onClick);
  return btn;
}

export function createCardHeader(
  doc: Document,
  counterLabel: string,
  showNav: boolean,
  onPrev: (event: MouseEvent) => void,
  onNext: (event: MouseEvent) => void
): HTMLDivElement {
  const hdr = doc.createElement("div");
  hdr.className = "hdr";
  const titleSpan = doc.createElement("span");
  titleSpan.textContent = "Zalo Smart Scheduler";
  const nav = doc.createElement("div");
  nav.className = "nav";
  const counter = doc.createElement("span");
  counter.setAttribute("data-role", "counter");
  counter.textContent = counterLabel;
  if (showNav) {
    nav.append(createActionButton(doc, "prev", "<", onPrev), counter, createActionButton(doc, "next", ">", onNext));
  } else {
    nav.append(counter);
  }
  hdr.append(titleSpan, nav);
  return hdr;
}

export function appendAmbiguityBanner(
  doc: Document,
  card: HTMLDivElement,
  item: QueuedSuggestionItem,
  showConfirmButton: boolean,
  onConfirm: (event: MouseEvent) => void
): void {
  if (item.draft.status !== "ambiguous") return;
  const warn = doc.createElement("div");
  warn.className = "warn";
  warn.setAttribute("data-role", "ambiguity-banner");
  const missing = item.draft.missingFields.length > 0 ? `Thiếu: ${item.draft.missingFields.join(", ")}` : "Cần bổ sung thông tin";
  warn.textContent = item.draft.ambiguityNote ? `${item.draft.ambiguityNote} (${missing})` : missing;
  if (showConfirmButton) {
    warn.appendChild(createActionButton(doc, "confirm-ambiguity", "Xác nhận giờ đã đúng", onConfirm));
  }
  card.appendChild(warn);
}

export function appendStatusAndSafeLink(doc: Document, card: HTMLDivElement, item: QueuedSuggestionItem): void {
  const statusText = item.status === "saved" ? "Đã lưu vào Google Calendar." : item.status === "saving" ? "Đang lưu..." : item.errorMessage;
  if (statusText) {
    const st = doc.createElement("div");
    st.className = "status";
    st.setAttribute("data-role", "status");
    st.textContent = statusText;
    card.appendChild(st);
  }
  const safeUrl = item.htmlLink ?? item.fallbackTemplateUrl;
  if (safeUrl !== null && isAllowedCalendarLinkUrl(safeUrl)) {
    const link = doc.createElement("a");
    link.className = "link";
    link.setAttribute("data-role", "calendar-link");
    link.href = safeUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = item.htmlLink !== null ? "Mở sự kiện trên Google Calendar" : "Tạo nhanh bằng Google Calendar URL";
    card.appendChild(link);
  }
}
