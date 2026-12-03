import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES, UPLOAD_SUBMIT_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { parseQuery, problems, readJsonBody } from "@/lib/http/problem";

const MAX_BATCH_ROWS = 200;

const getRowsQuerySchema = z.object({
  offset: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .optional()
    .default(0),
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .refine((n) => n >= 1 && n <= MAX_BATCH_ROWS)
    .optional()
    .default(MAX_BATCH_ROWS),
});

const postRowsSchema = z.object({
  offset: z.number().int().nonnegative(),
  rows: z.array(z.record(z.string(), z.unknown())).min(1),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return problems.badRequest("Invalid staged upload id.");
  const stagedId = Number(id);

  const parsed = parseQuery(request, getRowsQuerySchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withReadQuery(async (client) => {
      const header = await client.query<{
        id: string | number;
        submitted_by: string | number;
        rows_total: number;
      }>("select id, submitted_by, rows_total from staged_upload where id = $1", [
        stagedId,
      ]);
      if (header.rows.length === 0) return { kind: "not_found" as const };
      const h = header.rows[0];
      if (
        auth.user.role !== "admin" &&
        Number(h.submitted_by) !== auth.user.id
      ) {
        return { kind: "forbidden" as const };
      }

      const rowsRes = await client.query<{
        row_index: number;
        payload: Record<string, unknown>;
      }>(
        `select row_index, payload
         from staged_upload_row
         where staged_upload_id = $1
         order by row_index asc
         offset $2
         limit $3`,
        [stagedId, parsed.data.offset, parsed.data.limit],
      );

      return {
        kind: "ok" as const,
        rows_total: h.rows_total,
        offset: parsed.data.offset,
        rows: rowsRes.rows.map((r) => r.payload),
      };
    });

    if (outcome.kind === "not_found") {
      return problems.notFound("Staged upload not found.");
    }
    if (outcome.kind === "forbidden") {
      return problems.forbidden("Only admins or the submitter can view staged rows.");
    }

    return jsonResponse(
      request,
      {
        rows_total: outcome.rows_total,
        offset: outcome.offset,
        rows: outcome.rows,
      },
      { cacheClass: "N" },
    );
  } catch {
    return problems.internal("Failed to load staged upload rows.");
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(request, {
    roles: UPLOAD_SUBMIT_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return problems.badRequest("Invalid staged upload id.");
  const stagedId = Number(id);

  const parsed = await readJsonBody(request, postRowsSchema);
  if (!parsed.ok) return parsed.response;

  if (parsed.data.rows.length > MAX_BATCH_ROWS) {
    return problems.payloadTooLarge(
      `Batch exceeds maximum of ${MAX_BATCH_ROWS} rows.`,
    );
  }

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const header = await client.query<{
        id: string | number;
        submitted_by: string | number;
        state: string;
      }>(
        "select id, submitted_by, state from staged_upload where id = $1 for update",
        [stagedId],
      );
      if (header.rows.length === 0) return { kind: "not_found" as const };
      const h = header.rows[0];
      if (
        auth.user.role !== "admin" &&
        Number(h.submitted_by) !== auth.user.id
      ) {
        return { kind: "forbidden" as const };
      }
      if (h.state !== "pending") {
        return { kind: "not_pending" as const, state: h.state };
      }

      for (let i = 0; i < parsed.data.rows.length; i += 1) {
        await client.query(
          `insert into staged_upload_row (staged_upload_id, row_index, payload)
           values ($1, $2, $3::jsonb)
           on conflict (staged_upload_id, row_index) do update
           set payload = excluded.payload`,
          [stagedId, parsed.data.offset + i, JSON.stringify(parsed.data.rows[i])],
        );
      }

      const countRes = await client.query<{ cnt: number }>(
        "select count(*)::int as cnt from staged_upload_row where staged_upload_id = $1",
        [stagedId],
      );
      const total = countRes.rows[0]?.cnt ?? 0;

      await client.query(
        "update staged_upload set rows_total = $2 where id = $1",
        [stagedId, total],
      );

      return { kind: "ok" as const, stored: parsed.data.rows.length, rows_total: total };
    });

    if (outcome.kind === "not_found") {
      return problems.notFound("Staged upload not found.");
    }
    if (outcome.kind === "forbidden") {
      return problems.forbidden("You can only append rows to your own upload.");
    }
    if (outcome.kind === "not_pending") {
      return problems.conflict(
        `Staged upload is already ${outcome.state}.`,
        "already_resolved",
      );
    }

    return jsonResponse(
      request,
      { stored: outcome.stored, rows_total: outcome.rows_total },
      { cacheClass: "N" },
    );
  } catch {
    return problems.internal("Failed to store staged upload rows.");
  }
}
