import { z } from "zod";

export function encodeCursor(payload: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor<T>(cursor: string, schema: z.ZodType<T>): T | null {
  if (!cursor || cursor.length > 512) {
    return null;
  }
  try {
    const decoded = Buffer.from(cursor, "base64url").toString("utf8");
    const parsed: unknown = JSON.parse(decoded);
    const result = schema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function parseIfMatchVersion(headerValue: string | null): number | null {
  if (!headerValue) {
    return null;
  }
  let cleaned = headerValue.trim();
  if (cleaned.startsWith("W/")) {
    cleaned = cleaned.slice(2).trim();
  }
  if (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!/^\d+$/.test(cleaned)) {
    return null;
  }
  const version = Number(cleaned);
  return Number.isSafeInteger(version) && version >= 1 ? version : null;
}
