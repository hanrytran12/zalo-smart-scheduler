import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { build, type Plugin } from "vite";
import { describe, expect, it } from "vitest";
import { APPROVED_HOST_ORIGINS, assertAllowedCalendarEndpoint, assertAllowedGeminiEndpoint, assertAllowedOAuthRevokeEndpoint } from "../src/domain/endpoint-allowlist.js";
import { buildExtensionManifest, EXTENSION_CSP, REQUIRED_HOST_PERMISSIONS, REQUIRED_OAUTH_SCOPES, REQUIRED_PERMISSIONS } from "../src/manifest-config.js";

function listFilesRecursive(dir: string, exts: readonly string[]): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(full, exts));
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

describe("e2e-hardening: Hermetic MV3 Security Audit Across Manifest, Built Bundles & Repository Hygiene", () => {
  it("builds isolated MV3 artifacts cleanly and satisfies all 5 MV3 Security & Privacy axes", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "zss-mv3-audit-"));
    try {
      const emitManifest: Plugin = {
        name: "zss-audit-manifest",
        generateBundle() {
          this.emitFile({ type: "asset", fileName: "manifest.json", source: `${JSON.stringify(buildExtensionManifest(), null, 2)}\n` });
        }
      };
      await build({
        configFile: false, logLevel: "silent", plugins: [react(), emitManifest],
        build: {
          outDir, emptyOutDir: true, sourcemap: false,
          rollupOptions: {
            input: {
              "background/service-worker": resolve(process.cwd(), "src/background/service-worker.ts"),
              popup: resolve(process.cwd(), "src/ui/popup/index.html"),
              options: resolve(process.cwd(), "src/ui/options/index.html")
            },
            output: {
              entryFileNames: (c) => (c.name === "background/service-worker" ? `${c.name}.js` : "assets/[name]-[hash].js"),
              chunkFileNames: "assets/chunks/[name]-[hash].js", assetFileNames: "assets/[name]-[hash][extname]"
            }
          }
        }
      });
      await build({
        configFile: false, logLevel: "silent",
        build: { outDir, emptyOutDir: false, sourcemap: false, lib: { entry: resolve(process.cwd(), "src/content/content-entry.ts"), formats: ["iife"], name: "ZssContentEntry", fileName: () => "content/content-entry.js" } }
      });

      // Axis 1: Least-privilege manifest & endpoint allowlist
      const manifest = JSON.parse(readFileSync(join(outDir, "manifest.json"), "utf8")) as ReturnType<typeof buildExtensionManifest>;
      expect(manifest.manifest_version).toBe(3);
      expect(manifest.permissions).toEqual([...REQUIRED_PERMISSIONS]);
      expect(manifest.permissions).not.toContain("tabs");
      expect(manifest.permissions).not.toContain("scripting");
      expect(manifest.permissions).not.toContain("unlimitedStorage");
      expect(manifest.host_permissions).toEqual([...REQUIRED_HOST_PERMISSIONS]);
      expect(manifest.oauth2.scopes).toEqual([...REQUIRED_OAUTH_SCOPES]);
      expect("client_secret" in manifest.oauth2).toBe(false);
      expect("web_accessible_resources" in manifest).toBe(false);
      expect("externally_connectable" in manifest).toBe(false);
      expect(() => assertAllowedGeminiEndpoint(`${APPROVED_HOST_ORIGINS.geminiApi}/v1beta/models/gemini-2.5-flash:generateContent?key=leak`)).toThrow();
      expect(() => assertAllowedCalendarEndpoint(`${APPROVED_HOST_ORIGINS.googleCalendarApi}/calendar/v3/calendars/other/events`)).toThrow();
      expect(() => assertAllowedOAuthRevokeEndpoint(`${APPROVED_HOST_ORIGINS.googleOAuthRevoke}/revoke?token=leak`)).toThrow();

      // Axis 2 & 3: CSP, zero remote/dynamic code, isolated classic IIFE content script
      expect(manifest.content_security_policy.extension_pages).toBe(EXTENSION_CSP);
      const contentJs = readFileSync(join(outDir, "content/content-entry.js"), "utf8");
      const swJs = readFileSync(join(outDir, "background/service-worker.js"), "utf8");
      const popupHtml = readFileSync(join(outDir, "src/ui/popup/index.html"), "utf8");
      const optionsHtml = readFileSync(join(outDir, "src/ui/options/index.html"), "utf8");
      expect(popupHtml).not.toMatch(/<script\b(?![^>]*\bsrc=)/i);
      expect(optionsHtml).not.toMatch(/<script\b(?![^>]*\bsrc=)/i);
      expect(contentJs).not.toMatch(/\bimport\s|\bexport\s/);
      expect(contentJs).not.toContain("chrome.storage");
      expect(contentJs).not.toContain("innerHTML");
      expect(contentJs).not.toContain("outerHTML");
      expect(contentJs).not.toContain("insertAdjacentHTML");
      expect(contentJs).not.toMatch(/\beval\s*\(|new\s+Function\s*\(/);
      expect(swJs).not.toMatch(/\beval\s*\(|new\s+Function\s*\(/);
      expect(readFileSync(resolve(process.cwd(), "src/content/suggestion-card.ts"), "utf8")).toContain('attachShadow({ mode: "closed" })');

      // Axis 4 & 5: TRUSTED_CONTEXTS barrier (SW + imported Vite chunks), profile ID only (never .email), zero bundled secrets
      const swDeps = [...swJs.matchAll(/from\s*["'](\.\.?\/[^"']+)["']/g)].map((m) => readFileSync(resolve(join(outDir, "background"), m[1]!), "utf8"));
      const swRuntimeClosure = [swJs, ...swDeps].join("\n");
      expect(swRuntimeClosure).toContain("TRUSTED_CONTEXTS");
      expect(swRuntimeClosure).toContain("getProfileUserInfo");
      expect(readFileSync(resolve(process.cwd(), "src/background/service-worker.ts"), "utf8")).not.toMatch(/\.email\b/);
      const allJs = listFilesRecursive(outDir, [".js"]).map((f) => readFileSync(f, "utf8")).join("\n");
      expect(allJs).not.toMatch(/AIza[0-9A-Za-z\-_]{20,}/);
      expect(allJs).not.toContain("client_secret");
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("enforces < 200 lines, pure LF, zero any, named exports only, and zero circular imports across all src/ modules", () => {
    const srcFiles = listFilesRecursive(resolve(process.cwd(), "src"), [".ts", ".tsx"]);
    expect(srcFiles.length).toBeGreaterThan(25);
    const graph = new Map<string, string[]>();
    for (const file of srcFiles) {
      const content = readFileSync(file, "utf8");
      expect(content).not.toContain("\r");
      const lines = content.split("\n").length - (content.endsWith("\n") ? 1 : 0);
      expect(lines).toBeLessThan(200);
      expect(content).not.toMatch(/^\s*export\s+default\b/m);
      expect(content).not.toMatch(/\b:\s*any\b|\bas\s+any\b|<any>/);
      const deps: string[] = [];
      for (const m of content.matchAll(/(?:import|export)\s+(?:[^"']*?\s+from\s+)?["'](\.[^"']+)["']/g)) {
        const stem = m[1]!.replace(/\.js$/, "");
        const resolved = [".ts", ".tsx", ".mts"].map((ext) => resolve(join(file, ".."), `${stem}${ext}`)).find((p) => existsSync(p));
        if (resolved !== undefined) deps.push(resolved);
      }
      graph.set(file, deps);
    }
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const hasCycle = (node: string): boolean => {
      if (visiting.has(node)) return true;
      if (visited.has(node)) return false;
      visiting.add(node);
      for (const nxt of graph.get(node) ?? []) if (graph.has(nxt) && hasCycle(nxt)) return true;
      visiting.delete(node);
      visited.add(node);
      return false;
    };
    for (const node of graph.keys()) expect(hasCycle(node)).toBe(false);
  });
});
