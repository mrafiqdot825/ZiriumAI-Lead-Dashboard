import { createHash } from "node:crypto";

export type CacheClass = "N" | "R" | "S" | "L";

export const CACHE_CONTROL_HEADERS: Record<CacheClass, string> = {
  N: "no-store",
  R: "private, no-cache",
  S: "private, max-age=15, stale-while-revalidate=60",
  L: "private, max-age=300, stale-while-revalidate=3600",
};

export function computeEtag(body: string): string {
  const digest = createHash("sha256").update(body, "utf8").digest("base64url").slice(0, 24);
  return `"${digest}"`;
}

function stripWeakPrefix(tag: string): string {
  const trimmed = tag.trim();
  return trimmed.startsWith("W/") ? trimmed.slice(2).trim() : trimmed;
}

export function matchesIfNoneMatch(ifNoneMatchHeader: string | null, etag: string): boolean {
  if (!ifNoneMatchHeader) {
    return false;
  }
  const target = stripWeakPrefix(etag);
  return ifNoneMatchHeader
    .split(",")
    .map((part) => stripWeakPrefix(part))
    .some((candidate) => candidate === "*" || candidate === target);
}

export interface JsonResponseOptions {
  cacheClass: CacheClass;
  status?: number;
  headers?: Record<string, string>;
}

export function jsonResponse(
  request: Request | null,
  data: unknown,
  options: JsonResponseOptions,
): Response {
  const status = options.status ?? 200;
  const cacheControl = CACHE_CONTROL_HEADERS[options.cacheClass];
  const body = JSON.stringify(data);
  const headers = new Headers(options.headers);
  headers.set("Cache-Control", cacheControl);

  const usesEtag = (options.cacheClass === "R" || options.cacheClass === "L") && status === 200;
  if (usesEtag) {
    const etag = computeEtag(body);
    headers.set("ETag", etag);

    const ifNoneMatch = request?.headers.get("if-none-match") ?? null;
    if (matchesIfNoneMatch(ifNoneMatch, etag)) {
      return new Response(null, {
        status: 304,
        headers,
      });
    }
  }

  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(body, {
    status,
    headers,
  });
}
