/**
 * Layer 4 — In-Memory Sliding Window Rate Limiter & Photo Concurrency Lock.
 * Implements PRD Section 11:
 * - Telegram text/interactions: max 10 req/min per User ID; 11th triggers 1x cooldown notice,
 *   12..N within active window silently dropped.
 * - Telegram receipt photos: max 3 photos/min AND concurrency = 1 per User ID.
 * - PWA Login: max 5 failed attempts / 15 minutes per IP (HTTP 429).
 */

export interface RateLimitCheckResult {
  readonly allowed: boolean;
  readonly shouldSendCooldownNotice: boolean;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
}

interface UserWindowState {
  timestamps: number[];
  cooldownNoticeSentForCurrentBlock: boolean;
}

export class SlidingWindowLimiter {
  private readonly windows = new Map<string, UserWindowState>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly maxTrackedKeys: number;

  constructor(options: {
    readonly maxRequests: number;
    readonly windowMs: number;
    readonly maxTrackedKeys?: number;
  }) {
    this.maxRequests = options.maxRequests;
    this.windowMs = options.windowMs;
    this.maxTrackedKeys = options.maxTrackedKeys ?? 5000;
  }

  public consume(key: string, nowMs: number = Date.now()): RateLimitCheckResult {
    this.evictIfOversized(nowMs);

    const state = this.windows.get(key) ?? {
      timestamps: [],
      cooldownNoticeSentForCurrentBlock: false,
    };

    const windowStart = nowMs - this.windowMs;
    state.timestamps = state.timestamps.filter((ts) => ts > windowStart);

    // If user is back below the cap because old timestamps slid out, reset cooldown flag
    if (state.timestamps.length < this.maxRequests) {
      state.cooldownNoticeSentForCurrentBlock = false;
      state.timestamps.push(nowMs);
      this.windows.set(key, state);

      return {
        allowed: true,
        shouldSendCooldownNotice: false,
        remaining: Math.max(0, this.maxRequests - state.timestamps.length),
        retryAfterSeconds: 0,
      };
    }

    const oldestTimestamp = state.timestamps[0] ?? nowMs;
    const retryAfterMs = Math.max(1000, oldestTimestamp + this.windowMs - nowMs);
    const retryAfterSeconds = Math.ceil(retryAfterMs / 1000);

    const shouldSendCooldownNotice = !state.cooldownNoticeSentForCurrentBlock;
    state.cooldownNoticeSentForCurrentBlock = true;
    this.windows.set(key, state);

    return {
      allowed: false,
      shouldSendCooldownNotice,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  public peek(key: string, nowMs: number = Date.now()): RateLimitCheckResult {
    const state = this.windows.get(key);
    if (!state) {
      return {
        allowed: true,
        shouldSendCooldownNotice: false,
        remaining: this.maxRequests,
        retryAfterSeconds: 0,
      };
    }

    const windowStart = nowMs - this.windowMs;
    const active = state.timestamps.filter((ts) => ts > windowStart);
    if (active.length < this.maxRequests) {
      return {
        allowed: true,
        shouldSendCooldownNotice: false,
        remaining: this.maxRequests - active.length,
        retryAfterSeconds: 0,
      };
    }

    const oldest = active[0] ?? nowMs;
    const retryAfterSeconds = Math.ceil(
      Math.max(1000, oldest + this.windowMs - nowMs) / 1000,
    );

    return {
      allowed: false,
      shouldSendCooldownNotice: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  public reset(key: string): void {
    this.windows.delete(key);
  }

  private evictIfOversized(nowMs: number): void {
    if (this.windows.size < this.maxTrackedKeys) {
      return;
    }
    const windowStart = nowMs - this.windowMs;
    for (const [k, v] of this.windows) {
      const hasFresh = v.timestamps.some((ts) => ts > windowStart);
      if (!hasFresh) {
        this.windows.delete(k);
      }
      if (this.windows.size < this.maxTrackedKeys) {
        return;
      }
    }
    const firstKey = this.windows.keys().next().value;
    if (firstKey !== undefined) {
      this.windows.delete(firstKey);
    }
  }
}

export class ConcurrencyGuard {
  private readonly active = new Set<string>();

  public tryAcquire(key: string): boolean {
    if (this.active.has(key)) {
      return false;
    }
    this.active.add(key);
    return true;
  }

  public release(key: string): void {
    this.active.delete(key);
  }

  public isBusy(key: string): boolean {
    return this.active.has(key);
  }
}

export const TELEGRAM_TEXT_RATE_LIMIT = {
  maxRequests: 10,
  windowMs: 60_000,
} as const;

export const TELEGRAM_PHOTO_RATE_LIMIT = {
  maxRequests: 3,
  windowMs: 60_000,
} as const;

export const PWA_LOGIN_RATE_LIMIT = {
  maxRequests: 5,
  windowMs: 15 * 60_000,
} as const;
