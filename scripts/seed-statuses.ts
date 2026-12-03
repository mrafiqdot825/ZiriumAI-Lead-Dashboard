import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

interface CanonicalStatus {
  id: string;
  label: string;
  order: number;
  kind: string;
}

interface StatusAliasEntry {
  id: string;
  confidence: string;
}

interface StatusMapFile {
  canonical: CanonicalStatus[];
  aliases: Record<string, StatusAliasEntry>;
}

async function main() {
  const connectionString =
    process.env.DATABASE_URL_ADMIN || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL_ADMIN or DATABASE_URL must be set.");
  }

  const mapPath = path.resolve(
    process.cwd(),
    "json-mapping/config/status_map.json",
  );
  const statusMap = JSON.parse(
    fs.readFileSync(mapPath, "utf8"),
  ) as StatusMapFile;

  const pool = new Pool({ connectionString });
  try {
    await pool.query("begin");

    for (const s of statusMap.canonical) {
      await pool.query(
        `insert into status (code, label, sort_order, kind)
         values ($1, $2, $3, $4)
         on conflict (code) do update
         set label = excluded.label,
             sort_order = excluded.sort_order,
             kind = excluded.kind`,
        [s.id, s.label, s.order, s.kind],
      );
    }

    const res = await pool.query<{ id: number; code: string }>(
      "select id, code from status",
    );
    const idByCode = new Map(res.rows.map((r) => [r.code, Number(r.id)]));

    let aliasCount = 0;
    for (const [aliasNorm, entry] of Object.entries(statusMap.aliases)) {
      const statusId = idByCode.get(entry.id);
      if (!statusId) continue;
      await pool.query(
        `insert into status_alias (alias_norm, status_id, confidence)
         values ($1, $2, $3)
         on conflict do nothing`,
        [aliasNorm, statusId, entry.confidence],
      );
      aliasCount += 1;
    }

    await pool.query("commit");
    console.log(
      `Seeded ${statusMap.canonical.length} canonical statuses and ${aliasCount} status aliases.`,
    );
  } catch (err) {
    await pool.query("rollback").catch(() => {});
    throw err;
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
