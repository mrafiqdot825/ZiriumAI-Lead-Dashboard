import { connection } from "next/server";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";
import { parsePositiveIntId } from "@/lib/leads/detail";

const UNDO_WINDOW_DAYS = 7;

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/imports/[id]/undo">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: ADMIN_ONLY_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const batchId = parsePositiveIntId(rawId);
  if (!batchId) return problems.badRequest("Invalid import batch id.", "invalid_id");

  try {
    const outcome = await withUserTx(
      auth.user.id,
      async (client) => {
        const meta = await client.query<{ state: string; created_at: Date }>(
          `select state, created_at from import_batch where id = $1`,
          [batchId],
        );
        if (meta.rows.length === 0) return { kind: "not_found" as const };
        const row = meta.rows[0];
        if (row.state === "undone") return { kind: "already_undone" as const };

        const ageDays = (Date.now() - row.created_at.getTime()) / (1000 * 60 * 60 * 24);
        if (ageDays > UNDO_WINDOW_DAYS) {
          return { kind: "expired" as const };
        }

        const res = await client.query<{ result: Record<string, unknown> }>(
          `select import_undo($1, $2) as result`,
          [batchId, auth.user.id],
        );
        return { kind: "ok" as const, result: res.rows[0]?.result ?? {} };
      },
      { timeoutMs: 30_000 },
    );

    if (outcome.kind === "not_found") return problems.notFound("Import batch not found.");
    if (outcome.kind === "already_undone") {
      return problems.conflict("This import batch was already undone.", "already_undone");
    }
    if (outcome.kind === "expired") {
      return problems.unprocessable(
        `Imports older than ${UNDO_WINDOW_DAYS} days cannot be undone.`,
        "undo_window_expired",
      );
    }

    return jsonResponse(request, outcome.result, { cacheClass: "N" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to undo import.";
    return problems.unprocessable(message, "import_undo_failed");
  }
}
