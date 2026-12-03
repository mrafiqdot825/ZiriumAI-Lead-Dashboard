import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { fetchLeadDetail } from "@/lib/leads/detail";

const mergeBodySchema = z.object({
  keep_id: z.number().int().positive(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(request, {
    roles: WRITE_LEAD_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return problems.badRequest("Invalid duplicate candidate id.");
  }
  const candidateId = Number(id);

  const parsed = await readJsonBody(request, mergeBodySchema);
  if (!parsed.ok) return parsed.response;

  try {
    const result = await withUserTx(auth.user.id, async (client) => {
      const candRes = await client.query<{
        id: string | number;
        lead_a_id: string | number;
        lead_b_id: string | number;
        state: string;
      }>(
        `select id, lead_a_id, lead_b_id, state
         from duplicate_candidate
         where id = $1
         for update`,
        [candidateId],
      );

      if (candRes.rows.length === 0) {
        return { kind: "not_found" as const };
      }
      const cand = candRes.rows[0];
      if (cand.state !== "open") {
        return { kind: "already_resolved" as const, state: cand.state };
      }

      const leadA = Number(cand.lead_a_id);
      const leadB = Number(cand.lead_b_id);
      const keepId = parsed.data.keep_id;
      if (keepId !== leadA && keepId !== leadB) {
        return { kind: "invalid_keep_id" as const };
      }
      const dropId = keepId === leadA ? leadB : leadA;

      await client.query("select lead_merge($1, $2)", [keepId, dropId]);
      const keptLead = await fetchLeadDetail(client, keepId);

      return { kind: "ok" as const, kept_lead: keptLead, dropped_id: dropId };
    });

    if (result.kind === "not_found") {
      return problems.notFound("Duplicate candidate not found.");
    }
    if (result.kind === "already_resolved") {
      return problems.conflict(
        `Duplicate candidate is already ${result.state}.`,
        "already_resolved",
      );
    }
    if (result.kind === "invalid_keep_id") {
      return problems.badRequest(
        "keep_id must match one of the two leads in this duplicate pair.",
        "invalid_keep_id",
      );
    }

    return jsonResponse(
      request,
      {
        merged: true,
        dropped_id: result.dropped_id,
        lead: result.kept_lead,
      },
      { cacheClass: "N" },
    );
  } catch {
    return problems.internal("Failed to merge duplicate pair.");
  }
}
