import { connection } from "next/server";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";
import { parsePositiveIntId } from "@/lib/leads/detail";

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/drafts/[id]/skip">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const draftId = parsePositiveIntId(rawId);
  if (!draftId) return problems.badRequest("Invalid draft id.", "invalid_id");

  try {
    const updated = await withUserTx(auth.user.id, async (client) => {
      const res = await client.query<{ id: string | number; state: string }>(
        `update draft
         set state = 'skipped'
         where id = $1 and state in ('draft', 'ready')
         returning id, state`,
        [draftId],
      );
      return res.rows[0] ?? null;
    });

    if (!updated) return problems.notFound("Open draft not found.");
    return jsonResponse(request, { id: Number(updated.id), state: updated.state }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to skip draft.");
  }
}
