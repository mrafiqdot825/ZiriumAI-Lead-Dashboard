import { connection } from "next/server";
import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { getIdempotencyKey, runWithIdempotency } from "@/lib/http/idempotency";
import { problems, readJsonBody } from "@/lib/http/problem";
import { fetchLeadDetail, parsePositiveIntId } from "@/lib/leads/detail";
import { ALLOWED_CHANNELS } from "@/lib/leads/filters";

const createInteractionSchema = z.object({
  channel: z.enum(ALLOWED_CHANNELS),
  direction: z.enum(["out", "in", "internal"]),
  kind: z.enum(["message", "reply", "note", "meeting", "call"]),
  body: z.string().trim().max(20000).nullable().optional(),
  account_id: z.number().int().positive().nullable().optional(),
  status_id: z.number().int().positive().nullable().optional(),
  happened_at: z.string().datetime().optional(),
});

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]/interactions">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  if (!leadId) return problems.badRequest("Invalid lead id.", "invalid_id");

  const parsed = await readJsonBody(request, createInteractionSchema);
  if (!parsed.ok) return parsed.response;

  const input = parsed.data;
  if (input.kind === "reply" && input.direction !== "in") {
    return problems.badRequest('Interaction kind "reply" requires direction "in".', "invalid_direction");
  }
  if (input.kind === "note" && input.direction !== "internal") {
    return problems.badRequest('Interaction kind "note" requires direction "internal".', "invalid_direction");
  }

  const idempotencyKey = getIdempotencyKey(request);

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      return runWithIdempotency<Record<string, unknown>>(
        client,
        {
          userId: auth.user.id,
          key: idempotencyKey,
          method: "POST",
          path: `/api/v1/leads/${leadId}/interactions`,
        },
        async () => {
          const exists = await client.query<{ id: string | number }>(
            `select id from lead where id = $1 and deleted_at is null`,
            [leadId],
          );
          if (exists.rows.length === 0) {
            return { status: 404, body: { error: "not_found" } };
          }

          const inserted = await client.query<{ id: string | number; happened_at: Date }>(
            `insert into interaction (lead_id, account_id, channel, direction, kind, body, happened_at, created_by)
             values ($1, $2, $3, $4, $5, $6, coalesce($7::timestamptz, now()), $8)
             returning id, happened_at`,
            [
              leadId,
              input.account_id ?? null,
              input.channel,
              input.direction,
              input.kind,
              input.body ?? null,
              input.happened_at ?? null,
              auth.user.id,
            ],
          );

          // Rule #1 from ENDPOINTS.md: Interactions do not move last_activity_at by themselves.
          // Upsert lead_channel in the same transaction so last_activity_at and overall status update.
          if (input.kind !== "note" || input.status_id) {
            await client.query(
              `insert into lead_channel (
                 lead_id, channel, status_id, account_id, date_contacted, date_source, last_event_at
               )
               values ($1, $2, $3, $4, current_date, 'manual', now())
               on conflict (lead_id, channel) do update set
                 status_id = coalesce($3, lead_channel.status_id),
                 account_id = coalesce($4, lead_channel.account_id),
                 date_contacted = coalesce(lead_channel.date_contacted, current_date),
                 last_event_at = now(),
                 updated_at = now()`,
              [leadId, input.channel, input.status_id ?? null, input.account_id ?? null],
            );
          }

          if (input.kind === "reply" && input.body) {
            await client.query(`update lead set reply_text = $1 where id = $2`, [input.body, leadId]);
          }

          const lead = await fetchLeadDetail(client, leadId);
          return {
            status: 201,
            body: {
              interaction_id: Number(inserted.rows[0].id),
              lead,
            },
          };
        },
      );
    });

    if (outcome.status === 404) {
      return problems.notFound("Lead not found.");
    }
    return jsonResponse(request, outcome.body, { cacheClass: "N", status: outcome.status });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to record interaction.";
    return problems.unprocessable(message, "interaction_failed");
  }
}
