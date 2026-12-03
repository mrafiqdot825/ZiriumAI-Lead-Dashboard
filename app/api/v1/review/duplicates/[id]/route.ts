import { connection } from "next/server";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";
import { fetchLeadDetail } from "@/lib/leads/detail";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return problems.badRequest("Invalid duplicate candidate id.");
  }
  const candidateId = Number(id);

  try {
    const result = await withReadQuery(async (client) => {
      const res = await client.query<{
        id: string | number;
        lead_a_id: string | number;
        lead_b_id: string | number;
        reason: string;
        state: "open" | "merged" | "not_same";
        created_at: Date;
      }>(
        `select id, lead_a_id, lead_b_id, reason, state, created_at
         from duplicate_candidate
         where id = $1`,
        [candidateId],
      );
      if (res.rows.length === 0) return null;

      const row = res.rows[0];
      const leadA = await fetchLeadDetail(client, Number(row.lead_a_id));
      const leadB = await fetchLeadDetail(client, Number(row.lead_b_id));
      if (!leadA || !leadB) return null;

      return {
        id: Number(row.id),
        reason: row.reason,
        state: row.state,
        created_at: row.created_at.toISOString(),
        lead_a: leadA,
        lead_b: leadB,
      };
    });

    if (!result) {
      return problems.notFound("Duplicate candidate not found.");
    }

    return jsonResponse(request, result, { cacheClass: "R" });
  } catch {
    return problems.internal("Failed to load duplicate comparison.");
  }
}
