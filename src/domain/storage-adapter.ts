import type { StorageAccessLevelArea } from "./storage-barrier.js";

export interface KeyValueStorageArea {
  get(keys: string | readonly string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | readonly string[]): Promise<void>;
}

export interface TrustedKeyValueStorageArea extends KeyValueStorageArea, StorageAccessLevelArea {}

export interface InMemoryStorageArea extends TrustedKeyValueStorageArea {
  getAccessLevel(): "TRUSTED_AND_UNTRUSTED_CONTEXTS" | "TRUSTED_CONTEXTS";
  readAsUntrustedContext(key: string): Promise<Record<string, unknown>>;
}

// Honest offline fake modeling Chrome MV3 storage access levels for deterministic unit tests.
export function createInMemoryStorageArea(
  initialLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" | "TRUSTED_CONTEXTS" = "TRUSTED_AND_UNTRUSTED_CONTEXTS"
): InMemoryStorageArea {
  const data = new Map<string, unknown>();
  let accessLevel = initialLevel;

  const readKeys = (keys: string | readonly string[]): Record<string, unknown> => {
    const list = typeof keys === "string" ? [keys] : keys;
    const out: Record<string, unknown> = {};
    for (const key of list) {
      if (data.has(key)) {
        out[key] = structuredClone(data.get(key));
      }
    }
    return out;
  };

  return {
    async get(keys) {
      return readKeys(keys);
    },
    async set(items) {
      for (const [key, value] of Object.entries(items)) {
        data.set(key, structuredClone(value));
      }
    },
    async remove(keys) {
      const list = typeof keys === "string" ? [keys] : keys;
      for (const key of list) {
        data.delete(key);
      }
    },
    async setAccessLevel(options) {
      accessLevel = options.accessLevel;
    },
    getAccessLevel() {
      return accessLevel;
    },
    async readAsUntrustedContext(key) {
      if (accessLevel === "TRUSTED_CONTEXTS") {
        throw new Error("Access to storage is not allowed from untrusted contexts.");
      }
      return readKeys(key);
    }
  };
}
