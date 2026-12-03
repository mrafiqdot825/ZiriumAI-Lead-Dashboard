import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES, UPLOAD_COMMIT_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { decodeCursor, encodeCursor } from "@/lib/http/cursor";
import { parseQuery, problems, readJsonBody } from "@/lib/http/problem";

const listImportsSchema = z.object({
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .refine((n) => n >= 1 && n <= 100)
    .optional()
    .default(30),
  cursor: z.string().max(256).optional(),
});

const importCursorSchema = z.object({
  id: z.number().int().positive(),
});

interface ImportHistoryRow {
  id: string | number;
  source_list_id: string | number;
  source_list_name: string;
  mapping_id: string | null;
  file_name: string;
  file_sha256: string;
  sheet_name: string;
  mode: "initial" | "daily" | "manual";
  state: "committing" | "committed" | "failed" | "undone";
  started_by_name: string | null;
  rows_total: number;
  rows_added: number;
  rows_merged: number;
  rows_skipped: number;
  rows_failed: number;
  created_at: Date;
  committed_at: Date | null;
  undone_at: Date | null;
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const parsed = parseQuery(request, listImportsSchema);
  if (!parsed.ok) return parsed.response;

  const decoded = parsed.data.cursor
    ? decodeCursor(parsed.data.cursor, importCursorSchema)
    : null;
  if (parsed.data.cursor && !decoded) {
    return problems.badRequest("Invalid cursor.", "invalid_cursor");
  }

  const limit = parsed.data.limit;

  try {
    const payload = await withReadQuery(async (client) => {
      const values: unknown[] = [];
      let where = "";
      if (decoded) {
        values.push(decoded.id);
        where = "where b.id < $1";
      }
      values.push(limit + 1);
      const limitParam = `$${values.length}`;

      const res = await client.query<ImportHistoryRow>(
        `select
           b.id,
           b.source_list_id,
           sl.name as source_list_name,
           b.mapping_id,
           b.file_name,
           b.file_sha256,
           b.sheet_name,
           b.mode,
           b.state,
           u.name as started_by_name,
           b.rows_total,
           b.rows_added,
           b.rows_merged,
           b.rows_skipped,
           b.rows_failed,
           b.created_at,
           b.committed_at,
           b.undone_at
         from import_batch b
         join source_list sl on sl.id = b.source_list_id
         left join app_user u on u.id = b.started_by
         ${where}
         order by b.id desc
         limit ${limitParam}`,
        values,
      );

      const hasMore = res.rows.length > limit;
      const rows = hasMore ? res.rows.slice(0, limit) : res.rows;
      const items = rows.map((r) => ({
        id: Number(r.id),
        source_list_id: Number(r.source_list_id),
        source_list_name: r.source_list_name,
        mapping_id: r.mapping_id,
        file_name: r.file_name,
        file_sha256: r.file_sha256,
        sheet_name: r.sheet_name,
        mode: r.mode,
        state: r.state,
        started_by_name: r.started_by_name,
        rows_total: r.rows_total,
        rows_added: r.rows_added,
        rows_merged: r.rows_merged,
        rows_skipped: r.rows_skipped,
        rows_failed: r.rows_failed,
        created_at: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
        committed_at: r.committed_at instanceof Date ? r.committed_at.toISOString() : r.committed_at,
        undone_at: r.undone_at instanceof Date ? r.undone_at.toISOString() : r.undone_at,
      }));

      const next =
        hasMore && items.length > 0 ? encodeCursor({ id: items[items.length - 1].id }) : null;
      return { items, next };
    });

    return jsonResponse(request, payload, { cacheClass: "R" });
  } catch {
    return problems.internal("Failed to load import history.");
  }
}

const startImportSchema = z.object({
  source_list_name: z.string().trim().min(1).max(160),
  mapping_id: z
    .string()
    .regex(/^[a-z0-9_]+\.[a-z0-9_]+$/)
    .nullable()
    .optional(),
  file_name: z.string().trim().min(1).max(260),
  file_sha256: z.string().regex(/^[0-9a-f]{64}$/, "file_sha256 must be 64-char lowercase hex"),
  sheet_name: z.string().trim().max(160).default(""),
  mode: z.enum(["initial", "daily", "manual"]).default("daily"),
});

export async function POST(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: UPLOAD_COMMIT_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, startImportSchema);
  if (!parsed.ok) return parsed.response;

  const input = parsed.data;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const existing = await client.query<{
        id: string | number;
        state: "committing" | "committed" | "failed" | "undone";
      }>(
        `select id, state
         from import_batch
         where file_sha256 = $1 and sheet_name = $2 and state in ('committing', 'committed')
         limit 1`,
        [input.file_sha256, input.sheet_name],
      );

      if (existing.rows.length > 0) {
        const row = existing.rows[0];
        if (row.state === "committed") {
          return { kind: "already_committed" as const, batchId: Number(row.id) };
        }
        return { kind: "resumed" as const, batchId: Number(row.id) };
      }

      await client.query(
        `insert into source_list (name) values ($1) on conflict (lower(name)) do nothing`,
        [input.source_list_name],
      );
      const listRes = await client.query<{ id: string | number }>(
        `select id from source_list where lower(name) = lower($1)`,
        [input.source_list_name],
      );
      const sourceListId = Number(listRes.rows[0].id);

      // Only link mapping_id if it actually exists in the mapping table (bundled-only ids stay null)
      let verifiedMappingId: string | null = null;
      if (input.mapping_id) {
        const mapRes = await client.query<{ mapping_id: string }>(
          `select mapping_id from mapping where mapping_id = $1`,
          [input.mapping_id],
        );
        if (mapRes.rows.length > 0) {
          verifiedMappingId = mapRes.rows[0].mapping_id;
        }
      }

      const inserted = await client.query<{ id: string | number }>(
        `insert into import_batch (
           source_list_id, mapping_id, file_name, file_sha256, sheet_name, mode, state, started_by
         )
         values ($1, $2, $3, $4, $5, $6, 'committing', $7)
         returning id`,
        [
          sourceListId,
          verifiedMappingId,
          input.file_name,
          input.file_sha256,
          input.sheet_name,
          input.mode,
          auth.user.id,
        ],
      );

      return { kind: "created" as const, batchId: Number(inserted.rows[0].id) };
    });

    if (outcome.kind === "already_committed") {
      return problems.conflict(
        `This file and sheet were already committed in import #${outcome.batchId}.`,
        "already_committed",
        { batch_id: outcome.batchId },
      );
    }

    return jsonResponse(
      request,
      { batch_id: outcome.batchId, resumed: outcome.kind === "resumed" },
      { cacheClass: "N", status: outcome.kind === "resumed" ? 200 : 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to start import.";
    return problems.unprocessable(message, "import_start_failed");
  }
}
