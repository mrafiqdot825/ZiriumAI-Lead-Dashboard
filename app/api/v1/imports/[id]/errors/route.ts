import { connection } from "next/server";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { formatCsvRow } from "@/lib/csv/export";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";
import { parsePositiveIntId } from "@/lib/leads/detail";

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/v1/imports/[id]/errors">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const batchId = parsePositiveIntId(rawId);
  if (!batchId) return problems.badRequest("Invalid import batch id.", "invalid_id");

  const url = new URL(request.url);
  const format = url.searchParams.get("format");

  try {
    const items = await withReadQuery(async (client) => {
      const res = await client.query<{
        id: string | number;
        source_row: number;
        message: string;
        payload: Record<string, unknown> | null;
      }>(
        `select id, source_row, message, payload
         from import_row_error
         where import_batch_id = $1
         order by source_row asc, id asc
         limit 5000`,
        [batchId],
      );
      return res.rows.map((r) => ({
        id: Number(r.id),
        source_row: r.source_row,
        message: r.message,
        payload: r.payload,
      }));
    });

    if (format === "csv") {
      let csv = formatCsvRow(["Source Row", "Error Message", "Raw Display Name"]);
      for (const item of items) {
        const displayName =
          item.payload && typeof item.payload.display_name === "string"
            ? item.payload.display_name
            : "";
        csv += formatCsvRow([item.source_row, item.message, displayName]);
      }
      return new Response(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="import-${batchId}-errors.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return jsonResponse(request, { items }, { cacheClass: "R" });
  } catch {
    return problems.internal("Failed to load import errors.");
  }
}
