import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createChromeUiBridge } from "../shared/runtime-bridge.js";
import { OptionsApp } from "./OptionsApp.js";

export { OptionsApp };

const rootElement = document.getElementById("root");
if (rootElement !== null && typeof chrome !== "undefined" && chrome.runtime !== undefined) {
  createRoot(rootElement).render(
    <StrictMode>
      <OptionsApp bridge={createChromeUiBridge()} />
    </StrictMode>
  );
}
