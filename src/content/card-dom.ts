import { isAllowedCalendarLinkUrl } from "../domain/endpoint-allowlist.js";
import type { SavedEventTarget } from "../domain/schemas.js";
import type { DraftEditValues, QueuedSuggestionItem } from "./suggestion-queue.js";

export const CARD_HOST_ID = "zss-floating-host";
const SVG_NS = "http://www.w3.org/2000/svg";

export const CARD_STYLES = [
  ":host{all:initial;position:fixed;right:20px;bottom:76px;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-height:calc(100vh - 96px);overflow-y:auto}",
  ".card{width:356px;box-sizing:border-box;background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-radius:16px;box-shadow:0 18px 42px rgba(15,23,42,.18),0 4px 12px rgba(0,104,255,.1);overflow:hidden;font-size:13px}",
  ".hdr{display:flex;justify-content:space-between;align-items:center;padding:11px 14px;background:linear-gradient(135deg,#0068ff 0%,#0047b3 100%);color:#fff;font-weight:700;font-size:13.5px}",
  ".brand{display:flex;align-items:center;gap:8px}.brand-badge{width:26px;height:26px;border-radius:8px;background:rgba(255,255,255,.18);display:inline-flex;align-items:center;justify-content:center}",
  ".nav{display:flex;gap:5px;align-items:center}.nav span{font-size:11.5px;font-weight:600;padding:2px 8px;border-radius:999px;background:rgba(255,255,255,.2)}",
  ".nav button{border:1px solid rgba(255,255,255,.32);background:rgba(255,255,255,.15);color:#fff;width:24px;height:24px;border-radius:7px;padding:0;font-weight:700;cursor:pointer}.nav button:hover{background:rgba(255,255,255,.28)}",
  ".body{padding:12px 14px 14px;display:flex;flex-direction:column;gap:8px}",
  ".sem-row{display:flex;align-items:center}.sem-badge{font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;border:1px solid #cbd5e1;background:#f8fafc;color:#334155}.sem-badge.is-tentative{background:#fefce8;border-color:#fde047;color:#a16207}.sem-badge.is-confirmed{background:#ecfdf5;border-color:#6ee7b7;color:#047857}.sem-badge.is-rescheduled{background:#eff6ff;border-color:#93c5fd;color:#1d4ed8}.sem-badge.is-cancelled{background:#fef2f2;border-color:#fca5a5;color:#b91c1c}",
  ".warn{background:#fffbeb;color:#b45309;border:1px solid #fde68a;padding:8px 10px;border-radius:8px;font-size:12px;display:flex;flex-direction:column;gap:6px}",
  ".warn button{align-self:flex-start;border:1px solid #f59e0b;background:#fff;color:#92400e;border-radius:7px;padding:4px 9px;font-size:11.5px;font-weight:600;cursor:pointer}",
  ".upd{background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;padding:8px 10px;border-radius:8px;font-size:12px;display:flex;justify-content:space-between;align-items:center;gap:8px}",
  ".upd button{flex-shrink:0;border:1px solid #60a5fa;background:#fff;color:#1d4ed8;border-radius:7px;padding:4px 9px;font-size:11.5px;font-weight:600;cursor:pointer}",
  ".diff{background:#fff7ed;color:#9a3412;border:1px solid #fed7aa;padding:7px 9px;border-radius:8px;font-size:11.5px;line-height:1.4}",
  ".cand{background:#fff7ed;color:#9a3412;border:1px solid #fdba74;padding:8px 9px;border-radius:8px;font-size:11.5px;display:flex;flex-direction:column;gap:6px}.cand-list{display:flex;flex-direction:column;gap:4px}.cand-btn{text-align:left;border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:7px;padding:5px 8px;font-size:11.5px;cursor:pointer}.cand-btn.is-selected{border-color:#0068ff;background:#eff6ff;color:#0047b3;font-weight:600}",
  ".fld{display:flex;flex-direction:column;gap:4px}.row{display:grid;grid-template-columns:1fr 1fr;gap:8px}",
  "label{font-size:11.5px;font-weight:600;color:#475569}",
  "input{width:100%;box-sizing:border-box;border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;border-radius:8px;padding:7px 9px;font-size:12.5px;font-family:inherit;transition:border-color 140ms,box-shadow 140ms,background-color 140ms}",
  "input:focus{outline:none;background:#fff;border-color:#0068ff;box-shadow:0 0 0 3px rgba(0,104,255,.16)}",
  ".snip-wrap{display:flex;flex-direction:column;gap:3px}.snip-lbl{font-size:10px;font-weight:700;letter-spacing:.04em;color:#64748b}",
  ".snip{font-size:11.5px;line-height:1.45;color:#334155;background:#f8fafc;border-left:3px solid #0068ff;padding:7px 9px;border-radius:0 8px 8px 0;white-space:pre-wrap;word-break:break-word}",
  ".status{font-size:12px;font-weight:600;padding:7px 10px;border-radius:8px;background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe}",
  ".status-ok{background:#ecfdf5;color:#047857;border-color:#a7f3d0}.status-err{background:#fef2f2;color:#b91c1c;border-color:#fecaca}",
  ".link{display:inline-flex;align-items:center;justify-content:center;padding:7px 10px;border-radius:8px;background:#eff6ff;border:1px solid #bfdbfe;color:#0054d1;text-decoration:none;font-size:12px;font-weight:600}.link:hover{background:#dbeafe}",
  ".acts{display:flex;justify-content:flex-end;gap:8px;padding-top:9px;margin-top:2px;border-top:1px solid #e2e8f0}",
  ".acts button{border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:8px;padding:7px 13px;cursor:pointer;font-size:12.5px;font-weight:600;font-family:inherit}",
  ".acts button:hover:not(:disabled){background:#f8fafc;border-color:#94a3b8}",
  ".acts button.primary{background:#0068ff;color:#fff;border-color:#0068ff;box-shadow:0 2px 6px rgba(0,104,255,.22)}.acts button.primary:hover:not(:disabled){background:#0054d1}",
  ".acts button.danger{background:#dc2626;color:#fff;border-color:#dc2626}.acts button.danger:hover:not(:disabled){background:#b91c1c}",
  "button:disabled{opacity:.48;cursor:not-allowed}"
].join("");

function createBrandIconSvg(doc: Document): Element {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", "15");
  svg.setAttribute("height", "15");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2.2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const rect = doc.createElementNS(SVG_NS, "rect");
  rect.setAttribute("x", "3"); rect.setAttribute("y", "4"); rect.setAttribute("width", "18"); rect.setAttribute("height", "17"); rect.setAttribute("rx", "3");
  const path = doc.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4");
  svg.append(rect, path);
  return svg;
}

export function createLabeledInput(
  doc: Document, key: keyof DraftEditValues, labelText: string, inputType: string, value: string, onValueChange: (nextVal: string) => void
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
  doc: Document, action: string, text: string, onClick: (event: MouseEvent) => void, opts?: { readonly primary?: boolean; readonly danger?: boolean; readonly disabled?: boolean }
): HTMLButtonElement {
  const btn = doc.createElement("button");
  btn.type = "button";
  btn.setAttribute("data-action", action);
  if (opts?.primary) btn.className = "primary";
  else if (opts?.danger) btn.className = "danger";
  if (opts?.disabled) btn.disabled = true;
  btn.textContent = text;
  btn.addEventListener("click", onClick);
  return btn;
}

export function createCardHeader(
  doc: Document, counterLabel: string, showNav: boolean, onPrev: (event: MouseEvent) => void, onNext: (event: MouseEvent) => void
): HTMLDivElement {
  const hdr = doc.createElement("div");
  hdr.className = "hdr";
  const brand = doc.createElement("div");
  brand.className = "brand";
  const iconBadge = doc.createElement("span");
  iconBadge.className = "brand-badge";
  iconBadge.appendChild(createBrandIconSvg(doc));
  const titleSpan = doc.createElement("span");
  titleSpan.textContent = "Zalo Smart Scheduler";
  brand.append(iconBadge, titleSpan);
  const nav = doc.createElement("div");
  nav.className = "nav";
  const counter = doc.createElement("span");
  counter.setAttribute("data-role", "counter");
  counter.textContent = counterLabel;
  if (showNav) nav.append(createActionButton(doc, "prev", "<", onPrev), counter, createActionButton(doc, "next", ">", onNext));
  else nav.appendChild(counter);
  hdr.append(brand, nav);
  return hdr;
}

export function appendAmbiguityBanner(
  doc: Document, card: HTMLDivElement, item: QueuedSuggestionItem, showConfirmButton: boolean, onConfirm: (event: MouseEvent) => void
): void {
  const note = item.draft.ambiguityNote?.trim() ?? "";
  if (item.draft.status !== "ambiguous" && note.length === 0) return;
  const warn = doc.createElement("div");
  warn.className = "warn";
  warn.setAttribute("data-role", "ambiguity-banner");
  const missing = item.draft.missingFields.length > 0 ? `Thiếu: ${item.draft.missingFields.join(", ")}` : "";
  const txt = doc.createElement("span");
  txt.textContent = note && missing ? `${note} (${missing})` : note || missing || "Cần xác nhận thông tin";
  warn.appendChild(txt);
  if (showConfirmButton) warn.appendChild(createActionButton(doc, "confirm-ambiguity", "Xác nhận giờ đã đúng", onConfirm));
  card.appendChild(warn);
}

export function appendPendingUpdateBanner(
  doc: Document, card: HTMLDivElement, hasConflict: boolean, onApply: (event: MouseEvent) => void
): void {
  if (!hasConflict) return;
  const upd = doc.createElement("div");
  upd.className = "upd";
  upd.setAttribute("data-role", "update-conflict-banner");
  const txt = doc.createElement("span");
  txt.textContent = "Có cập nhật mới từ tin nhắn";
  upd.append(txt, createActionButton(doc, "apply-update", "Áp dụng bản mới", onApply));
  card.appendChild(upd);
}

export function appendSavedEventDiffBanner(doc: Document, card: HTMLDivElement, targetEvent: SavedEventTarget | null | undefined): void {
  if (targetEvent === undefined || targetEvent === null) return;
  const diff = doc.createElement("div");
  diff.className = "diff";
  diff.setAttribute("data-role", "saved-diff-banner");
  const startHm = targetEvent.previousStartISO.slice(11, 16);
  const endHm = targetEvent.previousEndISO.slice(11, 16);
  const dm = `${targetEvent.previousStartISO.slice(8, 10)}/${targetEvent.previousStartISO.slice(5, 7)}`;
  const loc = targetEvent.previousLocation ? ` • ${targetEvent.previousLocation}` : "";
  diff.textContent = `Lịch đã lưu trước đó: ${targetEvent.previousTitle} (${startHm}–${endHm}, ${dm}${loc})`;
  card.appendChild(diff);
}

export function appendStatusAndSafeLink(doc: Document, card: HTMLDivElement, item: QueuedSuggestionItem): void {
  const savedLabel = item.targetEvent?.mode === "cancel" ? "Đã xóa sự kiện khỏi Google Calendar." : item.targetEvent?.mode === "update" ? "Đã cập nhật sự kiện trên Google Calendar." : "Đã lưu vào Google Calendar.";
  const statusText = item.status === "saved" ? savedLabel : item.status === "saving" ? "Đang lưu..." : item.errorMessage;
  if (statusText) {
    const st = doc.createElement("div");
    st.className = item.status === "saved" ? "status status-ok" : item.status === "failed" ? "status status-err" : "status";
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

export function createSnippetBlock(doc: Document, sourceSnippet: string): HTMLDivElement {
  const wrap = doc.createElement("div");
  wrap.className = "snip-wrap";
  const lbl = doc.createElement("span");
  lbl.className = "snip-lbl";
  lbl.textContent = "TRÍCH TỪ TIN NHẮN";
  const snip = doc.createElement("div");
  snip.className = "snip";
  snip.setAttribute("data-role", "snippet");
  snip.textContent = sourceSnippet;
  wrap.append(lbl, snip);
  return wrap;
}
