import type { PrivacySafeLogger } from "./logger.js";

export interface StorageAccessLevelArea {
  setAccessLevel(options: { accessLevel: "TRUSTED_CONTEXTS" }): Promise<void>;
}

export type StorageBarrierState = "uninitialized" | "initializing" | "ready" | "failed";

export class StorageIsolationError extends Error {
  readonly code = "STORAGE_ISOLATION_UNAVAILABLE" as const;

  constructor(message = "Trusted storage isolation failed to initialize; operation blocked fail-closed") {
    super(message);
    this.name = "StorageIsolationError";
  }
}

export interface StorageBarrierInitResult {
  readonly ok: boolean;
  readonly state: StorageBarrierState;
  readonly errorCode: "STORAGE_ISOLATION_UNAVAILABLE" | null;
}

export class TrustedStorageBarrier {
  private readonly localStorageArea: StorageAccessLevelArea;
  private readonly logger: PrivacySafeLogger | undefined;
  private state: StorageBarrierState = "uninitialized";
  private inFlight: Promise<StorageBarrierInitResult> | null = null;

  constructor(localStorageArea: StorageAccessLevelArea, logger?: PrivacySafeLogger) {
    this.localStorageArea = localStorageArea;
    this.logger = logger;
  }

  getState(): StorageBarrierState {
    return this.state;
  }

  isReady(): boolean {
    return this.state === "ready";
  }

  assertReady(): void {
    if (this.state !== "ready") {
      throw new StorageIsolationError();
    }
  }

  async initialize(correlationId = "sw-boot"): Promise<StorageBarrierInitResult> {
    if (this.state === "ready") {
      return { ok: true, state: "ready", errorCode: null };
    }
    if (this.inFlight !== null) {
      return this.inFlight;
    }

    this.state = "initializing";
    const pending = this.runInitialization(correlationId);
    // Guard against synchronous throw/resolve inside setAccessLevel before assigning inFlight.
    if (this.state === "initializing") {
      this.inFlight = pending;
    }
    return pending;
  }

  async ensureReady(correlationId = "credential-access"): Promise<void> {
    const result = await this.initialize(correlationId);
    if (!result.ok) {
      throw new StorageIsolationError();
    }
  }

  private async runInitialization(correlationId: string): Promise<StorageBarrierInitResult> {
    try {
      await this.localStorageArea.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
      this.state = "ready";
      this.logger?.record({
        correlationId,
        stage: "storage_barrier",
        status: "ok"
      });
      return { ok: true, state: "ready", errorCode: null };
    } catch {
      this.state = "failed";
      this.logger?.record({
        correlationId,
        stage: "storage_barrier",
        status: "error",
        errorCode: "STORAGE_ISOLATION_UNAVAILABLE"
      });
      return { ok: false, state: "failed", errorCode: "STORAGE_ISOLATION_UNAVAILABLE" };
    } finally {
      this.inFlight = null;
    }
  }
}
