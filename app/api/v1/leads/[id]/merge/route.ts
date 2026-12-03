import { connection } from "next/server";
import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { fetchLeadDetail, parsePositiveIntId } from "@/lib/leads/detail";

const mergeSchema = z.object({
  drop_id: z.number().int().positive(),
});

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]/merge">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const keepId = parsePositiveIntId(rawId);
  if (!keepId) return problems.badRequest("Invalid lead id.", "invalid_id");

  const parsed = await readJsonBody(request, mergeSchema);
  if (!parsed.ok) return parsed.response;

  const dropId = parsed.data.drop_id;
  if (keepId === dropId) {
    return problems.badRequest("Cannot merge a lead into itself.", "same_lead");
  }

  try {
    const kept = await withUserTx(auth.user.id, async (client) => {
      await client.query(`select lead_merge($1, $2)`, [keepId, dropId]);
      return fetchLeadDetail(client, keepId);
    });

    if (!kept) return problems.notFound("Kept lead not found.");
    return jsonResponse(request, kept, { cacheClass: "N" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Merge failed.";
    return problems.unprocessable(message, "merge_failed");
  }
}
