/**
 * Layer 3 — Bounded O(1) In-Memory LRU Cache for Idempotency Protection.
 * Prevents duplicate processing of Telegram webhook retries (update_id / message_id).
 */
export class BoundedLruCache<K, V> {
  private readonly maxSize: number;
  private readonly store = new Map<K, V>();

  constructor(maxSize: number = 1000) {
    if (!Number.isInteger(maxSize) || maxSize <= 0) {
      throw new Error("LRU cache maxSize must be a positive integer");
    }
    this.maxSize = maxSize;
  }

  public has(key: K): boolean {
    return this.store.has(key);
  }

  public get(key: K): V | undefined {
    const existing = this.store.get(key);
    if (existing === undefined) {
      return undefined;
    }
    // Refresh recency
    this.store.delete(key);
    this.store.set(key, existing);
    return existing;
  }

  public set(key: K, value: V): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxSize) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, value);
  }

  public size(): number {
    return this.store.size;
  }

  public clear(): void {
    this.store.clear();
  }
}

export class IdempotencyGuard {
  private readonly seenIds: BoundedLruCache<string, number>;

  constructor(capacity: number = 1000) {
    this.seenIds = new BoundedLruCache<string, number>(capacity);
  }

  /**
   * Returns true if this key was newly claimed (safe to process),
   * or false if it was already processed/seen (duplicate webhook).
   */
  public tryClaim(key: string, nowMs: number = Date.now()): boolean {
    if (this.seenIds.get(key) !== undefined) {
      return false;
    }
    this.seenIds.set(key, nowMs);
    return true;
  }

  public size(): number {
    return this.seenIds.size();
  }
}
