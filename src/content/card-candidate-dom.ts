import type { SavedEventTarget } from "../domain/schemas.js";
import type { SemanticEventState } from "../domain/semantic-lifecycle.js";
import { createActionButton, createCardHeader } from "./card-dom.js";
import type { QueuedSuggestionItem } from "./suggestion-queue.js";

const SEMANTIC_BADGE_LABELS: Readonly<Record<SemanticEventState, string>> = {
  Tentative: "Dự kiến",
  Confirmed: "Đã chốt",
  Rescheduled: "Đổi lịch",
  Cancelled: "Hủy lịch"
};

export function appendSemanticStateBadge(doc: Document, body: HTMLDivElement, item: QueuedSuggestionItem): void {
  const state = item.semanticLifecycle?.semanticState;
  if (state === undefined) return;
  const row = doc.createElement("div");
  row.className = "sem-row";
  const badge = doc.createElement("span");
  badge.className = `sem-badge is-${state.toLowerCase()}`;
  badge.setAttribute("data-role", "semantic-badge");
  badge.setAttribute("data-semantic-state", state);
  badge.textContent = SEMANTIC_BADGE_LABELS[state];
  row.appendChild(badge);
  body.appendChild(row);
}

export function appendCandidateSelectorBanner(
  doc: Document,
  body: HTMLDivElement,
  candidates: readonly SavedEventTarget[],
  selectedId: string | null,
  onSelect: (calendarEventId: string, event: MouseEvent) => void
): void {
  if (candidates.length < 2) return;
  const wrap = doc.createElement("div");
  wrap.className = "cand";
  wrap.setAttribute("data-role", "candidate-selector");

  const prompt = doc.createElement("span");
  prompt.textContent = "Nhiều lịch đã lưu khớp ngữ cảnh — chọn đúng lịch hoặc Bỏ qua:";
  wrap.appendChild(prompt);

  const list = doc.createElement("div");
  list.className = "cand-list";
  for (const cand of candidates) {
    const startHm = cand.previousStartISO.slice(11, 16);
    const endHm = cand.previousEndISO.slice(11, 16);
    const dm = `${cand.previousStartISO.slice(8, 10)}/${cand.previousStartISO.slice(5, 7)}`;
    const loc = cand.previousLocation ? ` • ${cand.previousLocation}` : "";
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = selectedId === cand.calendarEventId ? "cand-btn is-selected" : "cand-btn";
    btn.setAttribute("data-action", "select-candidate");
    btn.setAttribute("data-candidate-id", cand.calendarEventId);
    btn.setAttribute("aria-pressed", selectedId === cand.calendarEventId ? "true" : "false");
    btn.textContent = `${cand.previousTitle} (${startHm}–${endHm}, ${dm}${loc})`;
    btn.addEventListener("click", (e) => { onSelect(cand.calendarEventId, e); });
    list.appendChild(btn);
  }
  wrap.appendChild(list);
  body.appendChild(wrap);
}

export function buildCardActionRow(params: {
  readonly doc: Document;
  readonly item: QueuedSuggestionItem;
  readonly candidateMode: "update" | "cancel" | null;
  readonly selectedTarget: SavedEventTarget | null;
  readonly disabled: boolean;
  readonly onAction: (action: "dismiss" | "save" | "update-existing" | "delete-existing", event: MouseEvent) => void;
}): { readonly row: HTMLDivElement; readonly saveBtnEl: HTMLButtonElement | null; readonly updateBtnEl: HTMLButtonElement | null } {
  const { doc, item, candidateMode, selectedTarget, disabled, onAction } = params;
  const acts = doc.createElement("div");
  acts.className = "acts";
  const dismissBtn = createActionButton(doc, "dismiss", "Bỏ qua", (e) => onAction("dismiss", e));
  if (candidateMode === "cancel") {
    const delBtn = createActionButton(
      doc, "delete-existing", item.status === "saved" ? "Đã xóa" : "Xóa lịch cũ",
      (e) => onAction("delete-existing", e),
      { danger: true, disabled: item.status === "saving" || item.status === "saved" || selectedTarget?.mode !== "cancel" }
    );
    acts.append(dismissBtn, delBtn);
    return { row: acts, saveBtnEl: null, updateBtnEl: null };
  }
  if (candidateMode === "update") {
    const saveBtnEl = createActionButton(doc, "save", "Tạo lịch mới", (e) => onAction("save", e), { disabled });
    const updateBtnEl = createActionButton(
      doc, "update-existing", item.status === "saved" ? "Đã cập nhật" : "Cập nhật lịch cũ",
      (e) => onAction("update-existing", e), { primary: true, disabled: disabled || selectedTarget?.mode !== "update" }
    );
    acts.append(dismissBtn, saveBtnEl, updateBtnEl);
    return { row: acts, saveBtnEl, updateBtnEl };
  }
  const saveBtnEl = createActionButton(doc, "save", item.status === "saved" ? "Đã lưu" : "Lưu Calendar", (e) => onAction("save", e), { primary: true, disabled });
  acts.append(dismissBtn, saveBtnEl);
  return { row: acts, saveBtnEl, updateBtnEl: null };
}

export function buildNoticeCardElement(
  doc: Document,
  message: string,
  tone: "info" | "error",
  onClose: (event: MouseEvent) => void
): HTMLDivElement {
  const card = doc.createElement("div");
  card.className = "card";
  card.setAttribute("data-role", "notice-card");
  card.appendChild(createCardHeader(doc, "Thông báo", false, () => undefined, () => undefined));
  const body = doc.createElement("div");
  body.className = "body";
  const status = doc.createElement("div");
  status.className = tone === "error" ? "status status-err" : "status";
  status.setAttribute("data-role", "notice-message");
  status.textContent = message;
  const acts = doc.createElement("div");
  acts.className = "acts";
  acts.appendChild(createActionButton(doc, "close-notice", "Đóng", onClose));
  body.append(status, acts);
  card.appendChild(body);
  return card;
}
