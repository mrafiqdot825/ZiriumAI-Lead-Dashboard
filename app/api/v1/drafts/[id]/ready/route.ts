import { connection } from "next/server";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";
import { parsePositiveIntId } from "@/lib/leads/detail";

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/drafts/[id]/ready">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const draftId = parsePositiveIntId(rawId);
  if (!draftId) return problems.badRequest("Invalid draft id.", "invalid_id");

  try {
    const updated = await withUserTx(auth.user.id, async (client) => {
      const res = await client.query<{ id: string | number; state: string; char_count: number }>(
        `update draft
         set state = 'ready'
         where id = $1 and state in ('draft', 'ready')
         returning id, state, char_count`,
        [draftId],
      );
      return res.rows[0] ?? null;
    });

    if (!updated) return problems.notFound("Open draft not found.");
    return jsonResponse(
      request,
      { id: Number(updated.id), state: updated.state, char_count: updated.char_count },
      { cacheClass: "N" },
    );
  } catch (err) {
    // trg_draft_guard raises when char_length(body) > template.max_len
    const message = err instanceof Error ? err.message : "Draft cannot be marked ready.";
    return problems.unprocessable(message, "draft_limit_exceeded");
  }
}
