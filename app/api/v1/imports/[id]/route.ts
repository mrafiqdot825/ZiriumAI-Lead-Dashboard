import { connection } from "next/server";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";
import { parsePositiveIntId } from "@/lib/leads/detail";

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/v1/imports/[id]">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const batchId = parsePositiveIntId(rawId);
  if (!batchId) return problems.badRequest("Invalid import batch id.", "invalid_id");

  try {
    const batch = await withReadQuery(async (client) => {
      const res = await client.query<{
        id: string | number;
        source_list_id: string | number;
        source_list_name: string;
        file_name: string;
        sheet_name: string;
        mode: string;
        state: string;
        rows_total: number;
        rows_added: number;
        rows_merged: number;
        rows_skipped: number;
        rows_failed: number;
        created_at: Date;
        committed_at: Date | null;
        undone_at: Date | null;
      }>(
        `select
           b.id, b.source_list_id, sl.name as source_list_name,
           b.file_name, b.sheet_name, b.mode, b.state,
           b.rows_total, b.rows_added, b.rows_merged, b.rows_skipped, b.rows_failed,
           b.created_at, b.committed_at, b.undone_at
         from import_batch b
         join source_list sl on sl.id = b.source_list_id
         where b.id = $1`,
        [batchId],
      );
      if (res.rows.length === 0) return null;
      const r = res.rows[0];
      return {
        id: Number(r.id),
        source_list_id: Number(r.source_list_id),
        source_list_name: r.source_list_name,
        file_name: r.file_name,
        sheet_name: r.sheet_name,
        mode: r.mode,
        state: r.state,
        rows_total: r.rows_total,
        rows_added: r.rows_added,
        rows_merged: r.rows_merged,
        rows_skipped: r.rows_skipped,
        rows_failed: r.rows_failed,
        created_at: r.created_at.toISOString(),
        committed_at: r.committed_at ? r.committed_at.toISOString() : null,
        undone_at: r.undone_at ? r.undone_at.toISOString() : null,
      };
    });

    if (!batch) return problems.notFound("Import batch not found.");
    return jsonResponse(request, batch, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to load import batch.");
  }
}
