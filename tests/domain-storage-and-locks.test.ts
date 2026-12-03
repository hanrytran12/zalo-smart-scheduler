import { describe, expect, it } from "vitest";
import { createPrivacySafeLogger } from "../src/domain/logger.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import {
  StorageIsolationError,
  TrustedStorageBarrier,
  type StorageAccessLevelArea
} from "../src/domain/storage-barrier.js";
import {
  LOCK_NAMES,
  LockOrderViolationError,
  OrderedLockCoordinator,
  createInMemoryLockManager
} from "../src/domain/storage-locks.js";
import { DomainStorageRepository } from "../src/domain/storage-repo.js";

describe("domain TRUSTED_CONTEXTS barrier (mocked Chrome storage)", () => {
  it("deduplicates concurrent init, fails closed on error, recovers on retry, and resets on SW restart", async () => {
    let attempts = 0;
    let shouldFail = true;
    const flakyStorage: StorageAccessLevelArea = {
      async setAccessLevel() {
        attempts += 1;
        await Promise.resolve();
        if (shouldFail) throw new Error("Simulated failure");
      }
    };
    const logger = createPrivacySafeLogger(() => 1_700_000_000_000);
    const barrier = new TrustedStorageBarrier(flakyStorage, logger);

    const [r1, r2] = await Promise.all([barrier.initialize("c1"), barrier.initialize("c2")]);
    expect(attempts).toBe(1);
    expect(r1.ok).toBe(false);
    expect(r2.ok).toBe(false);
    expect(() => barrier.assertReady()).toThrow(StorageIsolationError);

    shouldFail = false;
    await barrier.ensureReady("retry-1");
    expect(attempts).toBe(2);
    expect(barrier.isReady()).toBe(true);

    const restartedBarrier = new TrustedStorageBarrier(flakyStorage, logger);
    expect(restartedBarrier.getState()).toBe("uninitialized");
    expect(() => restartedBarrier.assertReady()).toThrow(StorageIsolationError);
  });

  it("recovers on retry after a synchronous throw inside setAccessLevel", async () => {
    let calls = 0;
    let throwSync = true;
    const syncThrowingStorage: StorageAccessLevelArea = {
      setAccessLevel() {
        calls += 1;
        if (throwSync) {
          throw new TypeError("Synchronous setAccessLevel failure");
        }
        return Promise.resolve();
      }
    };
    const barrier = new TrustedStorageBarrier(syncThrowingStorage);
    const first = await barrier.initialize("sync-boot");
    expect(first).toEqual({ ok: false, state: "failed", errorCode: "STORAGE_ISOLATION_UNAVAILABLE" });
    expect(calls).toBe(1);

    throwSync = false;
    const second = await barrier.initialize("sync-retry");
    expect(second).toEqual({ ok: true, state: "ready", errorCode: null });
    expect(calls).toBe(2);
    expect(barrier.isReady()).toBe(true);
  });

  it("blocks credential access when barrier fails and blocks untrusted context reads when ready", async () => {
    const local = createInMemoryStorageArea("TRUSTED_AND_UNTRUSTED_CONTEXTS");
    const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
    const locks = new OrderedLockCoordinator(createInMemoryLockManager());
    const failingBarrier = new TrustedStorageBarrier({
      async setAccessLevel() {
        throw new Error("Denied");
      }
    });
    const blockedRepo = new DomainStorageRepository({ local, session, barrier: failingBarrier, locks });

    await expect(
      blockedRepo.updateSettings((s) => ({ ...s, geminiApiKey: "synthetic-key" }))
    ).rejects.toThrow(StorageIsolationError);
    expect(await local.get("zss_settings_v1")).toEqual({});

    const workingBarrier = new TrustedStorageBarrier(local);
    const repo = new DomainStorageRepository({ local, session, barrier: workingBarrier, locks });
    await repo.updateSettings((s) => ({ ...s, geminiApiKey: "synthetic-key" }));
    await expect(local.readAsUntrustedContext("zss_settings_v1")).rejects.toThrow("untrusted contexts");
  });
});

describe("domain ordered Web Locks and concurrent storage RMW", () => {
  it("rejects out-of-order and duplicate locks to prevent deadlocks", async () => {
    const locks = new OrderedLockCoordinator(createInMemoryLockManager());

    await expect(
      locks.withLocks([LOCK_NAMES.L6_EVENT_WRITES, LOCK_NAMES.L2_SETTINGS_CONSENT], async () => {})
    ).rejects.toThrow(LockOrderViolationError);

    await expect(
      locks.withLocks(["unknown_runtime_lock" as unknown as typeof LOCK_NAMES.L1_AUTH], async () => {})
    ).rejects.toThrow(LockOrderViolationError);

    await expect(
      locks.withLocks(["toString" as unknown as typeof LOCK_NAMES.L1_AUTH], async () => {})
    ).rejects.toThrow(LockOrderViolationError);

    await expect(
      locks.withLocks(["constructor" as unknown as typeof LOCK_NAMES.L1_AUTH], async () => {})
    ).rejects.toThrow(LockOrderViolationError);

    await expect(
      locks.withLock(LOCK_NAMES.L5_SUGGESTIONS, (ctx) =>
        ctx.withNestedLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async () => {})
      )
    ).rejects.toThrow(LockOrderViolationError);

    const ok = await locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, (ctx) =>
      ctx.withNestedLock(LOCK_NAMES.L6_EVENT_WRITES, async () => "ordered-ok")
    );
    expect(ok).toBe("ordered-ok");
  });

  it("serializes concurrent storage read-modify-write without lost updates", async () => {
    const local = createInMemoryStorageArea("TRUSTED_CONTEXTS");
    const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
    const locks = new OrderedLockCoordinator(createInMemoryLockManager());
    const barrier = new TrustedStorageBarrier(local);
    const repo = new DomainStorageRepository({
      local,
      session,
      barrier,
      locks,
      nowMs: () => 1_700_000_000_000
    });

    const results = await Promise.all(
      Array.from({ length: 12 }, () => repo.recordRateLimitAttempt(10, 60_000))
    );
    expect(results.filter(Boolean)).toHaveLength(10);
    expect(results.filter((v) => !v)).toHaveLength(2);
  });
});
