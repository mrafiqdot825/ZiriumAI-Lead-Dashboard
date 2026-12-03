import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";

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

  try {
    const result = await withUserTx(auth.user.id, async (client) => {
      const upd = await client.query<{
        id: string | number;
        lead_a_id: string | number;
        lead_b_id: string | number;
        state: string;
      }>(
        `update duplicate_candidate
         set state = 'not_same'
         where id = $1 and state = 'open'
         returning id, lead_a_id, lead_b_id, state`,
        [candidateId],
      );

      if (upd.rows.length === 0) {
        const exists = await client.query<{ state: string }>(
          "select state from duplicate_candidate where id = $1",
          [candidateId],
        );
        if (exists.rows.length === 0) {
          return { kind: "not_found" as const };
        }
        return { kind: "already_resolved" as const, state: exists.rows[0].state };
      }

      const row = upd.rows[0];
      const names = await client.query<{ id: string | number; display_name: string }>(
        "select id, display_name from lead where id in ($1, $2)",
        [row.lead_a_id, row.lead_b_id],
      );
      const nameA =
        names.rows.find((r) => Number(r.id) === Number(row.lead_a_id))
          ?.display_name ?? `Lead #${row.lead_a_id}`;
      const nameB =
        names.rows.find((r) => Number(r.id) === Number(row.lead_b_id))
          ?.display_name ?? `Lead #${row.lead_b_id}`;

      await client.query(
        `insert into activity_log (user_id, lead_id, event_type, sentence)
         values ($1, $2, 'duplicate_dismissed', $3)`,
        [
          auth.user.id,
          row.lead_a_id,
          `${auth.user.name} marked ${nameA} and ${nameB} as different people.`,
        ],
      );

      return {
        kind: "ok" as const,
        id: Number(row.id),
        state: row.state,
      };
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

    return jsonResponse(
      request,
      { id: result.id, state: result.state },
      { cacheClass: "N" },
    );
  } catch {
    return problems.internal("Failed to mark pair as not the same.");
  }
}
