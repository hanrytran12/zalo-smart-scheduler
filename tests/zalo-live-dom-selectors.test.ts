// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { DEFAULT_ZALO_SELECTORS, extractActiveChatDescriptor, findScrollContainerElement } from "../src/content/dom-selectors.js";
import { ZaloDomAdapter, type NewMessageWindowEvent } from "../src/content/zalo-dom-adapter.js";

function renderLiveZaloLayout(opts: {
  readonly headerTitle: string;
  readonly convTitle: string;
  readonly avatarUids?: readonly string[];
  readonly multiAvatar?: boolean;
  readonly staticDataId?: string;
}): void {
  document.body.innerHTML = "";
  const root = document.createElement("div");
  root.id = "container";

  const convList = document.createElement("div");
  convList.id = "conversationList";
  const msgItem = document.createElement("div");
  msgItem.className = "msg-item";
  if (opts.staticDataId !== undefined) msgItem.setAttribute("data-id", opts.staticDataId);

  const convItem = document.createElement("div");
  convItem.className = "gridv2 conv-item conv-rel selected";
  if (opts.staticDataId !== undefined) convItem.setAttribute("data-id", opts.staticDataId);

  const avatarBox = document.createElement("div");
  avatarBox.className = opts.multiAvatar ? "zavatar zavatar-multi" : "zavatar zavatar-single";
  for (const uid of opts.avatarUids ?? []) {
    const img = document.createElement("img");
    img.className = "a-child";
    img.setAttribute("data-ava-uid", uid);
    avatarBox.appendChild(img);
  }
  const titleWrap = document.createElement("div");
  titleWrap.className = "conv-item-title__name truncate";
  const innerTitle = document.createElement("div");
  innerTitle.className = "truncate";
  innerTitle.textContent = opts.convTitle;
  titleWrap.appendChild(innerTitle);
  convItem.append(avatarBox, titleWrap);
  msgItem.appendChild(convItem);
  convList.appendChild(msgItem);

  const chatContainer = document.createElement("div");
  chatContainer.id = "chatViewContainer";
  const header = document.createElement("header");
  header.id = "header";
  const headerTitle = document.createElement("div");
  headerTitle.className = "header-title";
  headerTitle.textContent = opts.headerTitle;
  header.appendChild(headerTitle);

  const scrollOuter = document.createElement("div");
  scrollOuter.className = "transform-gpu";
  scrollOuter.setAttribute("style", "position: absolute; inset: 0px; overflow: scroll;");
  const list = document.createElement("div");
  list.id = "messageViewScroll";
  list.className = "message-view__scroll__inner";
  scrollOuter.appendChild(list);
  chatContainer.append(header, scrollOuter);

  root.append(convList, chatContainer);
  document.body.appendChild(root);
}

function appendZaloBubble(list: Element, qid: string, text: string): Element {
  const view = document.createElement("div");
  view.setAttribute("data-component", "message-content-view");
  view.setAttribute("data-qid", qid);
  const txtWrap = document.createElement("div");
  txtWrap.setAttribute("data-component", "message-text-content");
  const span = document.createElement("span");
  span.className = "text";
  span.textContent = text;
  txtWrap.appendChild(span);
  view.appendChild(txtWrap);
  list.appendChild(view);
  return view;
}

describe("Live Zalo Web DOM Identity & Nested Scroll Container", () => {
  it("resolves verified single-avatar UID across identical names and renames while rejecting static QA data-id values", () => {
    renderLiveZaloLayout({
      headerTitle: "Minh",
      convTitle: "Minh",
      avatarUids: ["4076886116439675631"],
      staticDataId: "div_TabMsg_ThrdChItem"
    });
    const first = extractActiveChatDescriptor(document, DEFAULT_ZALO_SELECTORS, "https://chat.zalo.me/");
    expect(first).toEqual({
      identityStatus: "verified",
      chatId: "zalo_ava_4076886116439675631",
      label: "Minh",
      source: "dom_active_conv_item_attr"
    });

    // Different friend with identical display name ("Minh") gets distinct verified chatId
    renderLiveZaloLayout({
      headerTitle: "Minh",
      convTitle: "Minh",
      avatarUids: ["9988776655443322110"],
      staticDataId: "div_TabMsg_ThrdChItem"
    });
    const second = extractActiveChatDescriptor(document, DEFAULT_ZALO_SELECTORS, "https://chat.zalo.me/");
    expect(second).toEqual({
      identityStatus: "verified",
      chatId: "zalo_ava_9988776655443322110",
      label: "Minh",
      source: "dom_active_conv_item_attr"
    });

    // Renaming the same contact keeps identical verified chatId
    renderLiveZaloLayout({ headerTitle: "Minh (Công ty)", convTitle: "Minh (Công ty)", avatarUids: ["9988776655443322110"] });
    const renamed = extractActiveChatDescriptor(document, DEFAULT_ZALO_SELECTORS, "https://chat.zalo.me/");
    expect(renamed?.identityStatus).toBe("verified");
    if (renamed?.identityStatus === "verified") expect(renamed.chatId).toBe("zalo_ava_9988776655443322110");
  });

  it("fails closed when only static Zalo QA data-id exists or when conversation has multi-member mosaic avatars", () => {
    renderLiveZaloLayout({ headerTitle: "My Documents", convTitle: "My Documents", staticDataId: "div_TabMsg_ThrdChFileXFER" });
    expect(extractActiveChatDescriptor(document, DEFAULT_ZALO_SELECTORS, "https://chat.zalo.me/")).toEqual({
      identityStatus: "unresolved",
      chatId: null,
      label: "My Documents",
      source: "none",
      unresolvedReason: "MISSING_STABLE_ID"
    });

    renderLiveZaloLayout({
      headerTitle: "Nhóm Dự Án",
      convTitle: "Nhóm Dự Án",
      avatarUids: ["1111111111111111111", "2222222222222222222"]
    });
    expect(extractActiveChatDescriptor(document, DEFAULT_ZALO_SELECTORS, "https://chat.zalo.me/")).toMatchObject({
      identityStatus: "unresolved",
      chatId: null,
      unresolvedReason: "MISSING_STABLE_ID"
    });

    renderLiveZaloLayout({ headerTitle: "Nhóm Mosaic", convTitle: "Nhóm Mosaic", avatarUids: ["1111111111111111111"], multiAvatar: true });
    expect(extractActiveChatDescriptor(document, DEFAULT_ZALO_SELECTORS, "https://chat.zalo.me/")).toMatchObject({
      identityStatus: "unresolved",
      chatId: null,
      unresolvedReason: "MISSING_STABLE_ID"
    });
  });

  it("binds ZaloDomAdapter scroll listener to outer overflow wrapper (.transform-gpu) to suppress history while capturing live bottom messages", async () => {
    renderLiveZaloLayout({
      headerTitle: "Anh Tuấn",
      convTitle: "Anh Tuấn",
      avatarUids: ["5556667778889990001"]
    });
    const scrollOuter = document.querySelector(".transform-gpu")!;
    const list = document.querySelector("#messageViewScroll")!;
    let scrollHeight = 2000;
    let scrollTop = 1400;
    Object.defineProperty(scrollOuter, "clientHeight", { configurable: true, get: () => 600 });
    Object.defineProperty(scrollOuter, "scrollHeight", { configurable: true, get: () => scrollHeight });
    Object.defineProperty(scrollOuter, "scrollTop", { configurable: true, get: () => scrollTop, set: (v: number) => { scrollTop = v; } });
    expect(findScrollContainerElement(list)).toBe(scrollOuter);

    const existing = appendZaloBubble(list, "1001@1700_0_555", "Tin nhắn cũ");
    let now = 10_000;
    const events: NewMessageWindowEvent[] = [];
    const adapter = new ZaloDomAdapter({
      root: document,
      selectors: DEFAULT_ZALO_SELECTORS,
      nowMs: () => now,
      scrollSuppressMs: 800,
      onNewMessageWindow: (evt) => events.push(evt)
    });
    adapter.start();
    expect(adapter.getActiveChatId()).toBe("zalo_ava_5556667778889990001");

    // User scrolls up on .transform-gpu -> prepended history must be suppressed
    scrollTop = 400;
    scrollOuter.dispatchEvent(new Event("scroll"));
    now = 10_100;
    const histEl = document.createElement("div");
    histEl.setAttribute("data-component", "message-content-view");
    histEl.setAttribute("data-qid", "0999@1600_0_555");
    const txt = document.createElement("span");
    txt.className = "text";
    txt.textContent = "Mai 8h họp (lịch sử cũ)";
    histEl.appendChild(txt);
    list.insertBefore(histEl, existing);
    await new Promise((r) => setTimeout(r, 15));
    expect(events).toHaveLength(0);

    // User returns to bottom and receives a new bottom message past scrollSuppressMs
    scrollHeight = 2200;
    scrollTop = 1600;
    scrollOuter.dispatchEvent(new Event("scroll"));
    now = 11_500;
    appendZaloBubble(list, "1002@1800_0_555", "Mai 9h họp dự án tại phòng B2");
    await new Promise((r) => setTimeout(r, 15));
    expect(events).toHaveLength(1);
    expect(events[0]?.chatId).toBe("zalo_ava_5556667778889990001");
    expect(events[0]?.latestMessage.sourceMessageId).toBe("1002@1800_0_555");
    adapter.stop();
  });
});
