const DEFAULT_WRITE_LIMIT = 120;
const DEFAULT_WINDOW_MS = 60_000;

const buckets = new Map<string, number[]>();

export type RateLimitResult =
  | { allowed: true; remaining: number }
  | { allowed: false; retryAfterSeconds: number };

export function checkWriteRateLimit(
  userId: string | number,
  options?: { limit?: number; windowMs?: number; nowMs?: number },
): RateLimitResult {
  const limit = options?.limit ?? DEFAULT_WRITE_LIMIT;
  const windowMs = options?.windowMs ?? DEFAULT_WINDOW_MS;
  const now = options?.nowMs ?? Date.now();
  const key = String(userId);
  const cutoff = now - windowMs;

  const existing = buckets.get(key) ?? [];
  const active = existing.filter((ts) => ts > cutoff);

  if (active.length >= limit) {
    const oldest = active[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, active);
    return { allowed: false, retryAfterSeconds };
  }

  active.push(now);
  buckets.set(key, active);
  return { allowed: true, remaining: limit - active.length };
}

export function resetWriteRateLimits(): void {
  buckets.clear();
}
