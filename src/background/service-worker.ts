import { createPrivacySafeLogger, type PrivacySafeLogger } from "../domain/logger.js";
import {
  TrustedStorageBarrier,
  type StorageAccessLevelArea,
  type StorageBarrierInitResult
} from "../domain/storage-barrier.js";

export type { StorageAccessLevelArea, StorageBarrierInitResult };

export interface RuntimeLifecycleApi {
  readonly onInstalled: {
    addListener(callback: () => void): void;
  };
  readonly onStartup: {
    addListener(callback: () => void): void;
  };
}

export async function enforceTrustedStorageAccess(
  localStorageArea: StorageAccessLevelArea,
  logger?: PrivacySafeLogger
): Promise<StorageBarrierInitResult> {
  const barrier = new TrustedStorageBarrier(localStorageArea, logger);
  return barrier.initialize("enforce-trusted-storage");
}

export function registerBaselineServiceWorkerListeners(
  runtimeApi: RuntimeLifecycleApi,
  localStorageArea: StorageAccessLevelArea,
  logger: PrivacySafeLogger = createPrivacySafeLogger()
): TrustedStorageBarrier {
  const barrier = new TrustedStorageBarrier(localStorageArea, logger);
  const triggerInit = (correlationId: string): void => {
    void barrier.initialize(correlationId).catch(() => {
      logger.record({
        correlationId,
        stage: "storage_barrier",
        status: "error",
        errorCode: "STORAGE_ISOLATION_UNAVAILABLE"
      });
    });
  };

  runtimeApi.onInstalled.addListener(() => triggerInit("sw-on-installed"));
  runtimeApi.onStartup.addListener(() => triggerInit("sw-on-startup"));
  triggerInit("sw-boot");
  return barrier;
}

if (
  typeof chrome !== "undefined" &&
  chrome.runtime !== undefined &&
  chrome.storage?.local !== undefined
) {
  registerBaselineServiceWorkerListeners(chrome.runtime, chrome.storage.local);
}
