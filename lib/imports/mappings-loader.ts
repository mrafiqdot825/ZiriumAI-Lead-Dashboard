import "server-only";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { PoolClient } from "pg";

export interface SavedMappingRecord {
  mapping_id: string;
  version: number;
  header_fingerprint: string[];
  body: Record<string, unknown>;
  source: "db" | "bundled";
  updated_at: string | null;
}

let cachedBundled: SavedMappingRecord[] | null = null;

export function loadBundledMappings(): SavedMappingRecord[] {
  if (cachedBundled) {
    return cachedBundled;
  }
  const dir = path.resolve(process.cwd(), "json-mapping", "mappings");
  const out: SavedMappingRecord[] = [];
  try {
    const files = readdirSync(dir)
      .filter((f) => f.endsWith(".mapping.json"))
      .sort();

    for (const file of files) {
      const raw = JSON.parse(readFileSync(path.join(dir, file), "utf8")) as Record<string, unknown>;
      const mappingId = typeof raw.mapping_id === "string" ? raw.mapping_id : null;
      if (!mappingId) continue;
      const match = (raw.match ?? {}) as Record<string, unknown>;
      const fingerprint = Array.isArray(match.header_fingerprint)
        ? match.header_fingerprint.map((x) => String(x))
        : [];
      out.push({
        mapping_id: mappingId,
        version: typeof raw.version === "number" ? raw.version : 1,
        header_fingerprint: fingerprint,
        body: raw,
        source: "bundled",
        updated_at: null,
      });
    }
  } catch {
    // Graceful fallback if json-mapping/mappings is unavailable
  }
  cachedBundled = out;
  return out;
}

export async function listAllMappings(client: PoolClient): Promise<SavedMappingRecord[]> {
  const dbRes = await client.query<{
    mapping_id: string;
    version: number;
    body: Record<string, unknown>;
    header_fingerprint: string[];
    updated_at: Date;
  }>(
    `select mapping_id, version, body, header_fingerprint, updated_at
     from mapping
     order by mapping_id asc`,
  );

  const byId = new Map<string, SavedMappingRecord>();
  for (const bundled of loadBundledMappings()) {
    byId.set(bundled.mapping_id, bundled);
  }
  for (const row of dbRes.rows) {
    byId.set(row.mapping_id, {
      mapping_id: row.mapping_id,
      version: row.version,
      header_fingerprint: row.header_fingerprint ?? [],
      body: row.body,
      source: "db",
      updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
    });
  }

  return Array.from(byId.values()).sort((a, b) => a.mapping_id.localeCompare(b.mapping_id));
}
