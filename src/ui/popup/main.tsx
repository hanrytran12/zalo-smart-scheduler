import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

export function PopupApp() {
  return (
    <main>
      <h1>Zalo Smart Scheduler</h1>
      <p>Automatic detection is OFF by default until explicit consent is granted.</p>
    </main>
  );
}

const rootElement = document.getElementById("root");
if (rootElement !== null) {
  createRoot(rootElement).render(
    <StrictMode>
      <PopupApp />
    </StrictMode>
  );
}
