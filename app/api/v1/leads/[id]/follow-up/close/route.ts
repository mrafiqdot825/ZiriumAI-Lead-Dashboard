import { connection } from "next/server";
import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { fetchLeadDetail, parsePositiveIntId } from "@/lib/leads/detail";

const closeFollowUpSchema = z.object({
  state: z.enum(["done", "skipped"]),
});

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]/follow-up/close">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  if (!leadId) return problems.badRequest("Invalid lead id.", "invalid_id");

  const parsed = await readJsonBody(request, closeFollowUpSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const lead = await withUserTx(auth.user.id, async (client) => {
      const updated = await client.query<{ id: string | number }>(
        `update follow_up
         set state = $1, closed_at = now()
         where lead_id = $2 and state = 'open'
         returning id`,
        [parsed.data.state, leadId],
      );
      if (updated.rows.length === 0) return null;
      return fetchLeadDetail(client, leadId);
    });

    if (!lead) return problems.notFound("No open follow-up for this lead.");
    return jsonResponse(request, lead, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to close follow-up.");
  }
}
