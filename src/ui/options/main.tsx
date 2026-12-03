import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

export function OptionsApp() {
  return (
    <main>
      <h1>Zalo Smart Scheduler — Options</h1>
      <p>BYOK settings and data-processing consent will be configured here.</p>
    </main>
  );
}

const rootElement = document.getElementById("root");
if (rootElement !== null) {
  createRoot(rootElement).render(
    <StrictMode>
      <OptionsApp />
    </StrictMode>
  );
}
