import { connection } from "next/server";
import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { parsePositiveIntId } from "@/lib/leads/detail";

const patchDraftSchema = z.object({
  body: z.string().trim().min(1).max(20000),
  due_on: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/v1/drafts/[id]">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const draftId = parsePositiveIntId(rawId);
  if (!draftId) return problems.badRequest("Invalid draft id.", "invalid_id");

  const parsed = await readJsonBody(request, patchDraftSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const updated = await withUserTx(auth.user.id, async (client) => {
      const res = await client.query<{
        id: string | number;
        body: string;
        char_count: number;
        state: string;
        due_on: Date;
      }>(
        `update draft
         set body = $1,
             due_on = coalesce($2::date, due_on),
             state = 'draft'
         where id = $3 and state in ('draft', 'ready')
         returning id, body, char_count, state, due_on`,
        [parsed.data.body, parsed.data.due_on ?? null, draftId],
      );
      if (res.rows.length === 0) return null;
      const r = res.rows[0];
      return {
        id: Number(r.id),
        body: r.body,
        char_count: r.char_count,
        state: r.state,
        due_on: r.due_on.toISOString().slice(0, 10),
      };
    });

    if (!updated) return problems.notFound("Open draft not found.");
    return jsonResponse(request, updated, { cacheClass: "N" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update draft.";
    return problems.unprocessable(message, "draft_update_failed");
  }
}
