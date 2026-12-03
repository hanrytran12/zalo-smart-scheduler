import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { build, defineConfig, loadEnv, type Plugin } from "vite";
import { buildExtensionManifest } from "./src/manifest-config.js";

function createManifestEmitPlugin(mode: string): Plugin {
  return {
    name: "zss-emit-mv3-manifest",
    generateBundle() {
      const env = loadEnv(mode, process.cwd(), "VITE_");
      const rawClientId = env["VITE_GOOGLE_OAUTH_CLIENT_ID"]?.trim();
      const rawPublicKey = env["VITE_EXTENSION_PUBLIC_KEY"]?.trim();
      const manifest = buildExtensionManifest({
        oauthClientId: rawClientId && rawClientId.length > 0 ? rawClientId : undefined,
        extensionPublicKey: rawPublicKey && rawPublicKey.length > 0 ? rawPublicKey : undefined
      });
      this.emitFile({
        type: "asset",
        fileName: "manifest.json",
        source: `${JSON.stringify(manifest, null, 2)}\n`
      });
    }
  };
}

function createContentScriptIifeBuildPlugin(): Plugin {
  return {
    name: "zss-build-content-script-iife",
    async closeBundle() {
      await build({
        configFile: false,
        logLevel: "warn",
        build: {
          outDir: "dist",
          emptyOutDir: false,
          sourcemap: false,
          lib: {
            entry: resolve(import.meta.dirname, "src/content/content-entry.ts"),
            formats: ["iife"],
            name: "ZssContentEntry",
            fileName: () => "content/content-entry.js"
          }
        }
      });
    }
  };
}

// Vite requires a default export for config module loading.
export default defineConfig(({ mode }) => ({
  plugins: [react(), createManifestEmitPlugin(mode), createContentScriptIifeBuildPlugin()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: {
        "background/service-worker": resolve(
          import.meta.dirname,
          "src/background/service-worker.ts"
        ),
        popup: resolve(import.meta.dirname, "src/ui/popup/index.html"),
        options: resolve(import.meta.dirname, "src/ui/options/index.html")
      },
      output: {
        entryFileNames: (chunk) => {
          if (chunk.name === "background/service-worker") {
            return `${chunk.name}.js`;
          }
          return "assets/[name]-[hash].js";
        },
        chunkFileNames: "assets/chunks/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]"
      }
    }
  }
}));
