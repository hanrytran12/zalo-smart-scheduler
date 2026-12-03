import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  EXTENSION_CSP,
  REQUIRED_HOST_PERMISSIONS,
  REQUIRED_OAUTH_SCOPES,
  REQUIRED_PERMISSIONS,
  SYNTHETIC_DEV_CLIENT_ID,
  buildExtensionManifest
} from "../src/manifest-config.js";
import {
  enforceTrustedStorageAccess,
  registerBaselineServiceWorkerListeners,
  type RuntimeLifecycleApi,
  type StorageAccessLevelArea
} from "../src/background/service-worker.js";
import {
  ZALO_WEB_ORIGIN,
  bootstrapContentBaseline,
  isAllowedZaloOrigin
} from "../src/content/content-entry.js";
import { createPrivacySafeLogger } from "../src/domain/logger.js";

describe("initial-setup MV3 manifest baseline", () => {
  it("builds an origin-level MV3 manifest with calendar.events.owned scope and strict CSP", () => {
    const manifest = buildExtensionManifest();

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual([...REQUIRED_PERMISSIONS]);
    expect(manifest.permissions).not.toContain("tabs");
    expect(manifest.permissions).not.toContain("scripting");
    expect(manifest.permissions).not.toContain("identity.email");
    expect(manifest.permissions).not.toContain("unlimitedStorage");
    expect(manifest.host_permissions).toEqual([...REQUIRED_HOST_PERMISSIONS]);
    expect(manifest.host_permissions).toContain("https://oauth2.googleapis.com/*");
    expect(manifest.oauth2.client_id).toBe(SYNTHETIC_DEV_CLIENT_ID);
    expect(manifest.oauth2.scopes).toEqual([...REQUIRED_OAUTH_SCOPES]);
    expect(manifest.content_security_policy.extension_pages).toBe(EXTENSION_CSP);
    expect("key" in manifest).toBe(false);
    expect("client_secret" in manifest.oauth2).toBe(false);
  });

  it("includes optional Base64 public key when provided for stable local Extension ID", () => {
    const syntheticKey = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA";
    const manifest = buildExtensionManifest({
      oauthClientId: "1234567890-synthetic.apps.googleusercontent.com",
      extensionPublicKey: syntheticKey
    });

    expect(manifest.oauth2.client_id).toBe("1234567890-synthetic.apps.googleusercontent.com");
    expect(manifest.key).toBe(syntheticKey);
  });

  it("rejects malformed OAuth client_id prefixes and invalid Base64 public keys", () => {
    expect(() => buildExtensionManifest({ oauthClientId: "not-a-google-client" })).toThrow();
    expect(() => buildExtensionManifest({ oauthClientId: "..apps.googleusercontent.com" })).toThrow();
    expect(() =>
      buildExtensionManifest({
        oauthClientId: SYNTHETIC_DEV_CLIENT_ID,
        extensionPublicKey: "abc"
      })
    ).toThrow("Invalid VITE_EXTENSION_PUBLIC_KEY");
    expect(() =>
      buildExtensionManifest({
        oauthClientId: SYNTHETIC_DEV_CLIENT_ID,
        extensionPublicKey: "invalid key with spaces\n"
      })
    ).toThrow("Invalid VITE_EXTENSION_PUBLIC_KEY");
  });
});

describe("initial-setup service worker and content script baselines", () => {
  it("enforces TRUSTED_CONTEXTS via TrustedStorageBarrier with fail-closed error handling", async () => {
    const calls: string[] = [];
    const fakeStorage: StorageAccessLevelArea = {
      async setAccessLevel(options) {
        calls.push(options.accessLevel);
      }
    };
    const installedListeners: Array<() => void> = [];
    const startupListeners: Array<() => void> = [];
    const fakeRuntime: RuntimeLifecycleApi = {
      onInstalled: { addListener: (cb) => installedListeners.push(cb) },
      onStartup: { addListener: (cb) => startupListeners.push(cb) }
    };

    const direct = await enforceTrustedStorageAccess(fakeStorage);
    expect(direct.ok).toBe(true);

    const logger = createPrivacySafeLogger(() => 1_700_000_000_000);
    const barrier = registerBaselineServiceWorkerListeners(fakeRuntime, fakeStorage, logger);
    await barrier.ensureReady();
    for (const cb of installedListeners) cb();
    for (const cb of startupListeners) cb();

    expect(barrier.isReady()).toBe(true);
    expect(calls[0]).toBe("TRUSTED_CONTEXTS");
    expect(calls[1]).toBe("TRUSTED_CONTEXTS");
  });

  it("handles setAccessLevel rejection without unhandled promise rejection", async () => {
    const failingStorage: StorageAccessLevelArea = {
      async setAccessLevel() {
        throw new Error("Simulated Chrome API failure");
      }
    };
    const logger = createPrivacySafeLogger(() => 1_700_000_000_000);
    const result = await enforceTrustedStorageAccess(failingStorage, logger);

    expect(result).toEqual({
      ok: false,
      state: "failed",
      errorCode: "STORAGE_ISOLATION_UNAVAILABLE"
    });
    expect(logger.getEntries()[0]?.errorCode).toBe("STORAGE_ISOLATION_UNAVAILABLE");
  });

  it("accepts only the exact https://chat.zalo.me origin in content script baseline", () => {
    expect(isAllowedZaloOrigin(ZALO_WEB_ORIGIN)).toBe(true);
    expect(bootstrapContentBaseline(ZALO_WEB_ORIGIN)).toBe(true);
    expect(isAllowedZaloOrigin("http://chat.zalo.me")).toBe(false);
    expect(isAllowedZaloOrigin("https://evil.example.com")).toBe(false);
  });
});

describe("initial-setup environment template hygiene", () => {
  it("documents public build-time env vars without secrets in .env.example", () => {
    const envExample = readFileSync(resolve(process.cwd(), ".env.example"), "utf8");

    expect(envExample).toContain("VITE_GOOGLE_OAUTH_CLIENT_ID=");
    expect(envExample).toContain("VITE_EXTENSION_PUBLIC_KEY=");
    expect(envExample.toLowerCase()).not.toContain("client_secret=");
    expect(envExample).not.toContain("\r");
  });

  it("keeps content script entry free of chrome.storage and innerHTML", () => {
    const contentSource = readFileSync(
      resolve(process.cwd(), "src/content/content-entry.ts"),
      "utf8"
    );

    expect(contentSource).not.toContain("chrome.storage");
    expect(contentSource).not.toContain("innerHTML");
    expect(contentSource).not.toContain("\r");
  });

  it("defines an acyclic 8-feature roadmap in feature_list.json", () => {
    const FeatureCatalogSchema = z.object({
      features: z.array(z.object({ id: z.string(), dependencies: z.array(z.string()) }))
    });
    const raw = FeatureCatalogSchema.parse(
      JSON.parse(readFileSync(resolve(process.cwd(), "feature_list.json"), "utf8")) as unknown
    );
    const idSet = new Set(raw.features.map((f) => f.id));

    expect(raw.features).toHaveLength(8);
    expect(raw.features[0]?.id).toBe("initial-setup");

    const visited = new Set<string>();
    const visiting = new Set<string>();
    const byId = new Map(raw.features.map((f) => [f.id, f.dependencies]));
    const hasCycle = (id: string): boolean => {
      if (visiting.has(id)) return true;
      if (visited.has(id)) return false;
      visiting.add(id);
      for (const dep of byId.get(id) ?? []) {
        expect(idSet.has(dep)).toBe(true);
        if (hasCycle(dep)) return true;
      }
      visiting.delete(id);
      visited.add(id);
      return false;
    };

    for (const feature of raw.features) {
      expect(hasCycle(feature.id)).toBe(false);
    }
  });
});
