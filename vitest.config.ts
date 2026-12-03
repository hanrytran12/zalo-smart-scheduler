import { defineConfig } from "vitest/config";

// Vitest requires a default export for config module loading.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    clearMocks: true,
    restoreMocks: true
  }
});
