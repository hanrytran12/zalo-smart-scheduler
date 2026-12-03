export interface StorageAccessLevelArea {
  setAccessLevel(options: { accessLevel: "TRUSTED_CONTEXTS" }): Promise<void>;
}

export interface RuntimeLifecycleApi {
  readonly onInstalled: {
    addListener(callback: () => void): void;
  };
  readonly onStartup: {
    addListener(callback: () => void): void;
  };
}

export async function enforceTrustedStorageAccess(
  localStorageArea: StorageAccessLevelArea
): Promise<void> {
  await localStorageArea.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
}

export function registerBaselineServiceWorkerListeners(
  runtimeApi: RuntimeLifecycleApi,
  localStorageArea: StorageAccessLevelArea
): void {
  const applyGuard = (): void => {
    void enforceTrustedStorageAccess(localStorageArea);
  };
  runtimeApi.onInstalled.addListener(applyGuard);
  runtimeApi.onStartup.addListener(applyGuard);
  applyGuard();
}

if (
  typeof chrome !== "undefined" &&
  chrome.runtime !== undefined &&
  chrome.storage?.local !== undefined
) {
  registerBaselineServiceWorkerListeners(chrome.runtime, chrome.storage.local);
}
