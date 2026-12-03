import { beforeEach, describe, expect, it } from "vitest";
import { checkWriteRateLimit, resetWriteRateLimits } from "./rate-limit";

describe("per-user write rate limiter", () => {
  beforeEach(() => {
    resetWriteRateLimits();
  });

  it("allows up to limit requests and blocks the next with Retry-After", () => {
    const base = 1_700_000_000_000;
    expect(checkWriteRateLimit(1, { limit: 2, windowMs: 60_000, nowMs: base })).toEqual({
      allowed: true,
      remaining: 1,
    });
    expect(checkWriteRateLimit(1, { limit: 2, windowMs: 60_000, nowMs: base + 1000 })).toEqual({
      allowed: true,
      remaining: 0,
    });

    const blocked = checkWriteRateLimit(1, { limit: 2, windowMs: 60_000, nowMs: base + 2000 });
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.retryAfterSeconds).toBe(58);
    }

    // After window passes, allowed again
    expect(checkWriteRateLimit(1, { limit: 2, windowMs: 60_000, nowMs: base + 61_000 }).allowed).toBe(true);
  });
});
