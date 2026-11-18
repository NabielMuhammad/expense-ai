import { describe, expect, it } from "vitest";
import {
  ConcurrencyGuard,
  PWA_LOGIN_RATE_LIMIT,
  SlidingWindowLimiter,
} from "@/infrastructure/security/sliding-window-limiter";

describe("SlidingWindowLimiter & ConcurrencyGuard", () => {
  it("recovers after the sliding window expires", () => {
    const limiter = new SlidingWindowLimiter({ maxRequests: 2, windowMs: 60_000 });
    expect(limiter.consume("u1", 1000).allowed).toBe(true);
    expect(limiter.consume("u1", 2000).allowed).toBe(true);

    const third = limiter.consume("u1", 3000);
    expect(third.allowed).toBe(false);
    expect(third.shouldSendCooldownNotice).toBe(true);

    const fourth = limiter.consume("u1", 4000);
    expect(fourth.allowed).toBe(false);
    expect(fourth.shouldSendCooldownNotice).toBe(false);

    // After 61 seconds from first timestamp, slot frees up
    const recovered = limiter.consume("u1", 62_000);
    expect(recovered.allowed).toBe(true);
  });

  it("enforces photo concurrency = 1", () => {
    const concurrency = new ConcurrencyGuard();
    expect(concurrency.tryAcquire("u1")).toBe(true);
    expect(concurrency.tryAcquire("u1")).toBe(false);
    concurrency.release("u1");
    expect(concurrency.tryAcquire("u1")).toBe(true);
  });

  it("blocks PWA login after 5 failures in 15 minutes", () => {
    const loginLimiter = new SlidingWindowLimiter(PWA_LOGIN_RATE_LIMIT);
    for (let i = 0; i < 5; i += 1) {
      expect(loginLimiter.consume("127.0.0.1", 1000 + i).allowed).toBe(true);
    }
    const sixth = loginLimiter.consume("127.0.0.1", 2000);
    expect(sixth.allowed).toBe(false);
    expect(sixth.retryAfterSeconds).toBeGreaterThan(800);
  });
});
