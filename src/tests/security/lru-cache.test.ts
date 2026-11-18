import { describe, expect, it } from "vitest";
import { BoundedLruCache, IdempotencyGuard } from "@/infrastructure/security/lru-cache";

describe("BoundedLruCache & IdempotencyGuard", () => {
  it("evicts least recently used key while refreshing touched entries", () => {
    const cache = new BoundedLruCache<string, number>(3);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);

    // Touch "a" so "b" becomes least recently used
    expect(cache.get("a")).toBe(1);

    cache.set("d", 4);
    expect(cache.has("b")).toBe(false);
    expect(cache.has("a")).toBe(true);
    expect(cache.has("c")).toBe(true);
    expect(cache.has("d")).toBe(true);
  });

  it("claims update IDs once and drops duplicates", () => {
    const guard = new IdempotencyGuard(1000);
    expect(guard.tryClaim("update:1001")).toBe(true);
    expect(guard.tryClaim("update:1001")).toBe(false);
    expect(guard.tryClaim("update:1002")).toBe(true);
  });
});
