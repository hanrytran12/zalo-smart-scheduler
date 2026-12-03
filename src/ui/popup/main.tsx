import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createChromeUiBridge } from "../shared/runtime-bridge.js";
import { PopupApp } from "./PopupApp.js";

export { PopupApp };

const rootElement = document.getElementById("root");
if (rootElement !== null && typeof chrome !== "undefined" && chrome.runtime !== undefined) {
  createRoot(rootElement).render(
    <StrictMode>
      <PopupApp bridge={createChromeUiBridge()} />
    </StrictMode>
  );
}
