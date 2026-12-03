import { connection } from "next/server";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";
import { fetchLeadDetail, parsePositiveIntId } from "@/lib/leads/detail";

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]/restore">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  if (!leadId) return problems.badRequest("Invalid lead id.", "invalid_id");

  try {
    const restored = await withUserTx(auth.user.id, async (client) => {
      const res = await client.query<{ id: string | number }>(
        `update lead
         set deleted_at = null
         where id = $1 and deleted_at is not null and merged_into_id is null
         returning id`,
        [leadId],
      );
      if (res.rows.length === 0) return null;
      return fetchLeadDetail(client, leadId);
    });

    if (!restored) {
      return problems.notFound("Soft-deleted lead not found (or already merged).");
    }
    return jsonResponse(request, restored, { cacheClass: "N" });
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "23505") {
      return problems.conflict(
        "Cannot restore: one of this lead's strong contacts or LinkedIn profile now belongs to another active lead.",
        "restore_conflict",
      );
    }
    return problems.internal("Failed to restore lead.");
  }
}
