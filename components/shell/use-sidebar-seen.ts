"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

export type SeenCountsMap = Record<string, number>;

/**
 * Unseen-notification badges are tracked ONLY on these 4 destinations:
 * Today (/), Leads (/leads), Import (/upload), and Accounts (/accounts).
 */
export const TRACKED_BADGE_ROUTES = [
  "/",
  "/leads",
  "/upload",
  "/accounts",
] as const;

/**
 * Routes that notify immediately on first load if count > 0
 * (instead of treating their initial count as already seen).
 */
const IMMEDIATE_ALERT_ROUTES = new Set<string>(["/upload"]);

const STORAGE_PREFIX = "ld_sidebar_seen_v2:";

export function isRouteActive(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/";
  if (href === "/accounts") {
    return (
      pathname === "/accounts" ||
      pathname.startsWith("/accounts/") ||
      pathname === "/linkedin" ||
      pathname.startsWith("/linkedin/")
    );
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Pure reconciliation logic:
 * - Initializes unseen keys: historical routes start at `current` (no noisy initial badge),
 *   immediate-alert routes (e.g. pending staged uploads on `/upload`) start at `0`.
 * - Active route is always marked seen (`seen = current`).
 * - If a route's count decreased (`current < seen`), ratchets `seen` down to `current`
 *   so future additions trigger a fresh notification badge.
 */
export function reconcileSeenCounts(
  prev: SeenCountsMap,
  currentCounts: SeenCountsMap,
  pathname: string,
): { next: SeenCountsMap; changed: boolean } {
  let changed = false;
  const next: SeenCountsMap = { ...prev };

  for (const href of TRACKED_BADGE_ROUTES) {
    const current = currentCounts[href];
    if (typeof current !== "number" || !Number.isFinite(current)) continue;

    const existing = next[href];
    const active = isRouteActive(href, pathname);

    if (active) {
      if (existing !== current) {
        next[href] = current;
        changed = true;
      }
      continue;
    }

    if (existing === undefined) {
      const initial = IMMEDIATE_ALERT_ROUTES.has(href) ? 0 : current;
      next[href] = initial;
      changed = true;
    } else if (current < existing) {
      next[href] = current;
      changed = true;
    }
  }

  return { next, changed };
}

/**
 * Computes the unseen badge delta for a given sidebar route.
 * Returns 0 when the route is currently active or not yet initialized.
 */
export function computeUnseenBadge(
  href: string,
  pathname: string,
  currentCounts: SeenCountsMap,
  seenMap: SeenCountsMap,
  ready: boolean,
): number {
  if (!ready || isRouteActive(href, pathname)) return 0;
  const current = currentCounts[href];
  if (typeof current !== "number" || current <= 0) return 0;

  const seen = seenMap[href];
  if (seen === undefined) {
    return IMMEDIATE_ALERT_ROUTES.has(href) ? current : 0;
  }
  return Math.max(0, current - seen);
}

// ---------- Lightweight external store synced with localStorage ----------

const EMPTY_MAP: SeenCountsMap = {};
const memoryCache = new Map<number, SeenCountsMap>();
const listeners = new Set<() => void>();

function emitChange() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readFromStorage(userId: number): SeenCountsMap {
  if (typeof window === "undefined") return EMPTY_MAP;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) return EMPTY_MAP;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return EMPTY_MAP;
    const clean: SeenCountsMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return EMPTY_MAP;
  }
}

function getSnapshotForUser(userId: number): SeenCountsMap {
  const cached = memoryCache.get(userId);
  if (cached) return cached;
  const loaded = readFromStorage(userId);
  if (typeof window !== "undefined") {
    memoryCache.set(userId, loaded);
  }
  return loaded;
}

function writeSnapshotForUser(userId: number, next: SeenCountsMap) {
  memoryCache.set(userId, next);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  emitChange();
}

export function useSidebarSeen(
  userId: number,
  pathname: string,
  currentCounts: SeenCountsMap,
  ready: boolean,
) {
  const seenMap = useSyncExternalStore(
    subscribe,
    () => getSnapshotForUser(userId),
    () => EMPTY_MAP,
  );

  useEffect(() => {
    if (!ready) return;
    const prev = getSnapshotForUser(userId);
    const { next, changed } = reconcileSeenCounts(prev, currentCounts, pathname);
    if (changed) {
      writeSnapshotForUser(userId, next);
    }
  }, [userId, pathname, currentCounts, ready]);

  const markTabSeen = useCallback(
    (href: string) => {
      const current = currentCounts[href];
      if (typeof current !== "number") return;
      const prev = getSnapshotForUser(userId);
      if (prev[href] === current) return;
      writeSnapshotForUser(userId, { ...prev, [href]: current });
    },
    [userId, currentCounts],
  );

  const getBadgeCount = useCallback(
    (href: string) => computeUnseenBadge(href, pathname, currentCounts, seenMap, ready),
    [pathname, currentCounts, seenMap, ready],
  );

  return { getBadgeCount, markTabSeen };
}
