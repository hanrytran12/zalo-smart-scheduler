import type { CompleteEventDraft } from "../domain/schemas.js";
import { appendCandidateSelectorBanner, appendSemanticStateBadge, buildCardActionRow, buildNoticeCardElement } from "./card-candidate-dom.js";
import {
  appendAmbiguityBanner, appendPendingUpdateBanner, appendSavedEventDiffBanner, appendStatusAndSafeLink, CARD_HOST_ID, CARD_STYLES,
  createCardHeader, createLabeledInput, createSnippetBlock
} from "./card-dom.js";
import { CardEditStateStore } from "./card-edit-state.js";
import { buildCompleteDraftFromEdits, type DraftEditValues, type QueuedSuggestionItem, type SuggestionQueueStore } from "./suggestion-queue.js";

export type CardUserAction = "save" | "update-existing" | "delete-existing" | "dismiss" | "prev" | "next" | "confirm-ambiguity" | "apply-update";

export interface SuggestionCardCallbacks {
  readonly onSave: (payload: {
    readonly suggestionId: string;
    readonly draftRevision: number;
    readonly expectedChatId: string | null;
    readonly draft: CompleteEventDraft;
    readonly saveMode?: "create_new" | "update_existing";
    readonly targetCalendarEventId?: string;
  }) => void;
  readonly onDelete?: (payload: { readonly suggestionId: string; readonly draftRevision: number; readonly expectedChatId: string | null; readonly targetCalendarEventId?: string }) => void;
  readonly onDismiss: (payload: { readonly suggestionId: string; readonly draftRevision: number }) => void;
}

export class SuggestionCardController {
  private readonly doc: Document;
  private readonly queue: SuggestionQueueStore;
  private readonly callbacks: SuggestionCardCallbacks;
  private readonly fallbackOffset: string | undefined;
  private readonly editState = new CardEditStateStore();
  private readonly resolvedAmbiguityKeys = new Set<string>();
  private readonly selectedCandidateIds = new Map<string, string>();

  private hostEl: HTMLDivElement | null = null;
  private shadowRoot: ShadowRoot | null = null;
  private containerEl: HTMLDivElement | null = null;
  private saveBtnEl: HTMLButtonElement | null = null;
  private updateBtnEl: HTMLButtonElement | null = null;
  private notice: { readonly message: string; readonly tone: "info" | "error" } | null = null;

  constructor(deps: { readonly doc: Document; readonly queue: SuggestionQueueStore; readonly callbacks: SuggestionCardCallbacks; readonly fallbackOffset?: string }) {
    this.doc = deps.doc;
    this.queue = deps.queue;
    this.callbacks = deps.callbacks;
    this.fallbackOffset = deps.fallbackOffset;
  }

  getShadowRoot(): ShadowRoot | null { return this.shadowRoot; }
  showNotice(message: string, tone: "info" | "error" = "info"): void { this.notice = { message, tone }; this.render(); }
  clearNotice(rerender = true): void { if (this.notice === null) return; this.notice = null; if (rerender) this.render(); }

  private ensureMounted(): void {
    if (this.hostEl !== null && this.hostEl.isConnected && this.shadowRoot !== null && this.containerEl !== null) return;
    const host = this.doc.createElement("div");
    host.id = CARD_HOST_ID;
    // Closed Shadow DOM prevents untrusted host-page JS from traversing host.shadowRoot to tamper draft inputs.
    const shadow = host.attachShadow({ mode: "closed" });
    const style = this.doc.createElement("style");
    style.textContent = CARD_STYLES;
    const container = this.doc.createElement("div");
    shadow.append(style, container);
    (this.doc.body ?? this.doc.documentElement).appendChild(host);
    this.hostEl = host;
    this.shadowRoot = shadow;
    this.containerEl = container;
  }

  unmount(): void {
    this.saveBtnEl = null;
    this.updateBtnEl = null;
    this.containerEl = null;
    this.shadowRoot = null;
    this.hostEl?.remove();
    this.hostEl = null;
    this.editState.clear();
    this.resolvedAmbiguityKeys.clear();
    this.selectedCandidateIds.clear();
    this.notice = null;
  }

  private ambiguityKey(item: QueuedSuggestionItem): string { return `${item.suggestionId}:${item.draftRevision}`; }

  private pruneStaleEdits(): void {
    const all = this.queue.getAll();
    const activeIds = new Set(all.map((x) => x.suggestionId));
    this.editState.prune(activeIds);
    for (const id of this.selectedCandidateIds.keys()) if (!activeIds.has(id)) this.selectedCandidateIds.delete(id);
    const activeAmb = new Set(all.map((x) => this.ambiguityKey(x)));
    for (const key of this.resolvedAmbiguityKeys) if (!activeAmb.has(key)) this.resolvedAmbiguityKeys.delete(key);
  }

  private resolveSelectedTarget(item: QueuedSuggestionItem) {
    if (item.targetEvent !== undefined && item.targetEvent !== null) return item.targetEvent;
    const sel = this.selectedCandidateIds.get(item.suggestionId);
    return sel !== undefined ? item.candidateTargets?.find((c) => c.calendarEventId === sel) ?? null : null;
  }

  selectCandidate(calendarEventId: string, event: Pick<Event, "isTrusted">): boolean {
    if (event.isTrusted !== true) return false;
    const item = this.queue.getActive();
    if (item === null || !item.candidateTargets?.some((c) => c.calendarEventId === calendarEventId)) return false;
    this.selectedCandidateIds.set(item.suggestionId, calendarEventId);
    this.render();
    return true;
  }

  private requiresAmbiguityResolution(item: QueuedSuggestionItem): boolean {
    const hasReason = item.draft.missingFields.length > 0 || (item.draft.ambiguityNote !== null && item.draft.ambiguityNote.trim().length > 0);
    return item.draft.status === "ambiguous" && hasReason && !this.resolvedAmbiguityKeys.has(this.ambiguityKey(item));
  }

  private isSaveDisabled(item: QueuedSuggestionItem, edits: DraftEditValues): boolean {
    if (item.status === "saving" || item.status === "saved") return true;
    if (this.requiresAmbiguityResolution(item)) return true;
    return !buildCompleteDraftFromEdits(item.draft, edits, this.fallbackOffset).ok;
  }

  handleUserAction(action: CardUserAction, event: Pick<Event, "isTrusted">): boolean {
    if (event.isTrusted !== true) return false;
    const item = this.queue.getActive();
    if (item === null) return false;
    if (action === "prev" || action === "next") {
      if (action === "prev") this.queue.prev(); else this.queue.next();
      this.render();
      return true;
    }
    if (action === "confirm-ambiguity") { this.resolvedAmbiguityKeys.add(this.ambiguityKey(item)); this.render(); return true; }
    if (action === "apply-update") { if (!this.editState.applyPending(item.suggestionId)) return false; this.render(); return true; }
    if (action === "dismiss") {
      this.editState.delete(item.suggestionId); this.resolvedAmbiguityKeys.delete(this.ambiguityKey(item)); this.selectedCandidateIds.delete(item.suggestionId);
      this.callbacks.onDismiss({ suggestionId: item.suggestionId, draftRevision: item.draftRevision }); return true;
    }
    const selectedTarget = this.resolveSelectedTarget(item);
    if (action === "delete-existing") {
      if (selectedTarget?.mode !== "cancel" || item.status === "saving" || item.status === "saved") return false;
      this.callbacks.onDelete?.({ suggestionId: item.suggestionId, draftRevision: item.draftRevision, expectedChatId: item.chatId, targetCalendarEventId: selectedTarget.calendarEventId }); return true;
    }
    if (action === "update-existing" && selectedTarget?.mode !== "update") return false;
    const edits = this.editState.syncAndGet(item).values;
    if (this.isSaveDisabled(item, edits)) return false;
    const assembled = buildCompleteDraftFromEdits(item.draft, edits, this.fallbackOffset);
    if (!assembled.ok) return false;
    const inUpdateFlow = item.targetEvent?.mode === "update" || item.candidateTargets?.[0]?.mode === "update";
    const saveMode = action === "update-existing" ? "update_existing" : inUpdateFlow ? "create_new" : undefined;
    this.callbacks.onSave({ suggestionId: item.suggestionId, draftRevision: item.draftRevision, expectedChatId: item.chatId, draft: assembled.draft, ...(saveMode !== undefined ? { saveMode } : {}), ...(action === "update-existing" && selectedTarget !== null ? { targetCalendarEventId: selectedTarget.calendarEventId } : {}) });
    return true;
  }

  render(): void {
    this.pruneStaleEdits();
    const item = this.queue.getActive();
    if (item === null && this.notice === null) { this.containerEl?.replaceChildren(); this.saveBtnEl = null; this.updateBtnEl = null; return; }
    this.ensureMounted();
    if (this.containerEl === null) return;
    this.containerEl.replaceChildren();
    if (this.notice !== null) this.containerEl.appendChild(buildNoticeCardElement(this.doc, this.notice.message, this.notice.tone, (e) => { if (e.isTrusted === true) this.clearNotice(); }));
    if (item === null) { this.saveBtnEl = null; this.updateBtnEl = null; return; }

    const card = this.doc.createElement("div");
    card.className = "card";
    card.setAttribute("data-suggestion-id", item.suggestionId);
    card.appendChild(createCardHeader(this.doc, this.queue.getCounterLabel(), this.queue.getSize() > 1, (e) => { this.handleUserAction("prev", e); }, (e) => { this.handleUserAction("next", e); }));

    const body = this.doc.createElement("div");
    body.className = "body";
    const entry = this.editState.syncAndGet(item);
    const showConfirm = this.requiresAmbiguityResolution(item) && buildCompleteDraftFromEdits(item.draft, entry.values, this.fallbackOffset).ok;
    const selectedTarget = this.resolveSelectedTarget(item);
    const candidateMode = item.targetEvent?.mode ?? item.candidateTargets?.[0]?.mode ?? null;
    appendSemanticStateBadge(this.doc, body, item);
    appendAmbiguityBanner(this.doc, body, item, showConfirm, (e) => { this.handleUserAction("confirm-ambiguity", e); });
    if (item.targetEvent == null && item.candidateTargets && item.candidateTargets.length >= 2) {
      appendCandidateSelectorBanner(this.doc, body, item.candidateTargets, selectedTarget?.calendarEventId ?? null, (id, e) => { this.selectCandidate(id, e); });
    } else appendSavedEventDiffBanner(this.doc, body, item.targetEvent ?? null);
    appendPendingUpdateBanner(this.doc, body, entry.hasUpdateConflict, (e) => { this.handleUserAction("apply-update", e); });

    const makeField = (key: keyof DraftEditValues, label: string, type: string): HTMLDivElement =>
      createLabeledInput(this.doc, key, label, type, entry.values[key], (val) => {
        const next = this.editState.recordEdit(item, key, val);
        if (item.draft.status === "ambiguous" && (key === "startTime" || key === "endTime" || key === "date" || key === "title")) this.resolvedAmbiguityKeys.add(this.ambiguityKey(item));
        const locked = this.isSaveDisabled(item, next);
        if (this.saveBtnEl !== null) this.saveBtnEl.disabled = locked;
        if (this.updateBtnEl !== null) this.updateBtnEl.disabled = locked || selectedTarget?.mode !== "update";
      });
    const timeRow = this.doc.createElement("div");
    timeRow.className = "row";
    timeRow.append(makeField("startTime", "Bắt đầu", "time"), makeField("endTime", "Kết thúc", "time"));
    body.append(makeField("title", "Tiêu đề", "text"), makeField("date", "Ngày", "date"), timeRow, makeField("location", "Địa điểm", "text"));
    body.appendChild(createSnippetBlock(this.doc, item.draft.sourceSnippet));
    appendStatusAndSafeLink(this.doc, body, item);

    const built = buildCardActionRow({ doc: this.doc, item, candidateMode, selectedTarget, disabled: this.isSaveDisabled(item, entry.values), onAction: (action, e) => { this.handleUserAction(action, e); } });
    this.saveBtnEl = built.saveBtnEl; this.updateBtnEl = built.updateBtnEl;
    body.appendChild(built.row); card.appendChild(body); this.containerEl.appendChild(card);
  }
}
