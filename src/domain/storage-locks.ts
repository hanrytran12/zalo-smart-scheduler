export const LOCK_NAMES = {
  L1_AUTH: "zss_lock_auth",
  L2_SETTINGS_CONSENT: "zss_lock_settings_consent",
  L3_INFLIGHT: "zss_lock_inflight",
  L4_RATE_LIMIT: "zss_lock_rate_limit",
  L5_SUGGESTIONS: "zss_lock_suggestions",
  L6_EVENT_WRITES: "zss_lock_event_writes",
  L7_MSG_DEDUPE: "zss_lock_msg_dedupe"
} as const;

export type LockKey = keyof typeof LOCK_NAMES;
export type LockName = (typeof LOCK_NAMES)[LockKey];

export const LOCK_RANK: Readonly<Record<LockName, number>> = {
  [LOCK_NAMES.L1_AUTH]: 1,
  [LOCK_NAMES.L2_SETTINGS_CONSENT]: 2,
  [LOCK_NAMES.L3_INFLIGHT]: 3,
  [LOCK_NAMES.L4_RATE_LIMIT]: 4,
  [LOCK_NAMES.L5_SUGGESTIONS]: 5,
  [LOCK_NAMES.L6_EVENT_WRITES]: 6,
  [LOCK_NAMES.L7_MSG_DEDUPE]: 7
};

const LOCK_RANK_MAP = new Map<string, number>(Object.entries(LOCK_RANK));

export interface WebLocksLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

export class LockOrderViolationError extends Error {
  readonly code = "ERR_LOCK_ORDER_VIOLATION" as const;

  constructor(message: string) {
    super(message);
    this.name = "LockOrderViolationError";
  }
}

export interface LockScopeContext {
  withNestedLock<T>(nextLock: LockName, fn: (ctx: LockScopeContext) => Promise<T>): Promise<T>;
}

export function assertStrictlyAscendingLockOrder(locks: readonly LockName[]): void {
  let prevRank = 0;
  for (const lock of locks) {
    const rank = LOCK_RANK_MAP.get(lock);
    if (rank === undefined || rank <= prevRank) {
      throw new LockOrderViolationError(
        `Lock '${String(lock)}' (rank ${String(rank)}) cannot be acquired after rank ${prevRank}`
      );
    }
    prevRank = rank;
  }
}

export class OrderedLockCoordinator {
  private readonly locks: WebLocksLike;

  constructor(locks: WebLocksLike) {
    this.locks = locks;
  }

  async withLock<T>(lockName: LockName, fn: (ctx: LockScopeContext) => Promise<T>): Promise<T> {
    return this.acquireWithFloor(lockName, 0, fn);
  }

  async withLocks<T>(lockNames: readonly LockName[], fn: () => Promise<T>): Promise<T> {
    if (lockNames.length === 0) {
      return fn();
    }
    assertStrictlyAscendingLockOrder(lockNames);
    const runAtIndex = async (index: number): Promise<T> => {
      const current = lockNames[index];
      if (current === undefined) {
        return fn();
      }
      return this.locks.request(current, () => runAtIndex(index + 1));
    };
    return runAtIndex(0);
  }

  private async acquireWithFloor<T>(
    lockName: LockName,
    minExclusiveRank: number,
    fn: (ctx: LockScopeContext) => Promise<T>
  ): Promise<T> {
    const rank = LOCK_RANK_MAP.get(lockName);
    if (rank === undefined || rank <= minExclusiveRank) {
      throw new LockOrderViolationError(
        `Nested lock '${String(lockName)}' (rank ${String(rank)}) violates order after rank ${minExclusiveRank}`
      );
    }
    return this.locks.request(lockName, async () => {
      const nestedCtx: LockScopeContext = {
        withNestedLock: (nextLock, nestedFn) => this.acquireWithFloor(nextLock, rank, nestedFn)
      };
      return fn(nestedCtx);
    });
  }
}

// Deterministic FIFO in-memory lock manager for offline unit tests (models Web Locks exclusivity).
export function createInMemoryLockManager(): WebLocksLike {
  const tails = new Map<string, Promise<void>>();

  return {
    async request<T>(name: string, callback: () => Promise<T>): Promise<T> {
      const previous = tails.get(name) ?? Promise.resolve();
      let releaseCurrent: () => void = () => {};
      const current = new Promise<void>((resolve) => {
        releaseCurrent = resolve;
      });
      const queued = previous.then(() => current);
      tails.set(name, queued);

      await previous;
      try {
        return await callback();
      } finally {
        releaseCurrent();
        if (tails.get(name) === queued) {
          tails.delete(name);
        }
      }
    }
  };
}
