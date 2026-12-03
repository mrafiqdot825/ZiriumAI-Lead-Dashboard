import { connection } from "next/server";
import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const bulkDraftsSchema = z.object({
  draft_ids: z.array(z.number().int().positive()).min(1).max(200),
  action: z.enum(["ready", "skip"]),
});

export async function POST(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, bulkDraftsSchema);
  if (!parsed.ok) return parsed.response;

  const targetState = parsed.data.action === "ready" ? "ready" : "skipped";
  const ids = Array.from(new Set(parsed.data.draft_ids)).sort((a, b) => a - b);

  try {
    const updated = await withUserTx(auth.user.id, async (client) => {
      const res = await client.query<{ id: string | number }>(
        `update draft
         set state = $1
         where id = any($2::bigint[]) and state in ('draft', 'ready')
         returning id`,
        [targetState, ids],
      );
      return res.rows.map((r) => Number(r.id));
    });

    return jsonResponse(request, { updated: updated.length, ids: updated }, { cacheClass: "N" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bulk draft action failed.";
    return problems.unprocessable(message, "draft_bulk_failed");
  }
}
