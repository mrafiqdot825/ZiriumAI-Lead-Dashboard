import { connection } from "next/server";
import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { fetchLeadDetail, parsePositiveIntId } from "@/lib/leads/detail";

const putFollowUpSchema = z.object({
  due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "due_on must be YYYY-MM-DD"),
  note: z.string().trim().max(1000).nullable().optional(),
});

export async function PUT(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]/follow-up">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  if (!leadId) return problems.badRequest("Invalid lead id.", "invalid_id");

  const parsed = await readJsonBody(request, putFollowUpSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const lead = await withUserTx(auth.user.id, async (client) => {
      const exists = await client.query<{ id: string | number }>(
        `select id from lead where id = $1 and deleted_at is null`,
        [leadId],
      );
      if (exists.rows.length === 0) return null;

      await client.query(
        `update follow_up set state = 'skipped', closed_at = now()
         where lead_id = $1 and state = 'open'`,
        [leadId],
      );
      await client.query(
        `insert into follow_up (lead_id, due_on, note, created_by)
         values ($1, $2::date, $3, $4)`,
        [leadId, parsed.data.due_on, parsed.data.note ?? null, auth.user.id],
      );

      return fetchLeadDetail(client, leadId);
    });

    if (!lead) return problems.notFound("Lead not found.");
    return jsonResponse(request, lead, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to set follow-up.");
  }
}
