import { connection } from "next/server";
import { UPLOAD_COMMIT_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";
import { parsePositiveIntId } from "@/lib/leads/detail";

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/imports/[id]/finish">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: UPLOAD_COMMIT_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const batchId = parsePositiveIntId(rawId);
  if (!batchId) return problems.badRequest("Invalid import batch id.", "invalid_id");

  try {
    const batch = await withUserTx(auth.user.id, async (client) => {
      await client.query(`select import_finish($1, $2)`, [batchId, auth.user.id]);
      const res = await client.query<{
        id: string | number;
        state: string;
        rows_total: number;
        rows_added: number;
        rows_merged: number;
        rows_skipped: number;
        rows_failed: number;
        committed_at: Date | null;
      }>(
        `select id, state, rows_total, rows_added, rows_merged, rows_skipped, rows_failed, committed_at
         from import_batch
         where id = $1`,
        [batchId],
      );
      if (res.rows.length === 0) return null;
      const r = res.rows[0];
      return {
        id: Number(r.id),
        state: r.state,
        rows_total: r.rows_total,
        rows_added: r.rows_added,
        rows_merged: r.rows_merged,
        rows_skipped: r.rows_skipped,
        rows_failed: r.rows_failed,
        committed_at: r.committed_at ? r.committed_at.toISOString() : null,
      };
    });

    if (!batch) return problems.notFound("Import batch not found.");
    return jsonResponse(request, batch, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to finish import batch.");
  }
}
