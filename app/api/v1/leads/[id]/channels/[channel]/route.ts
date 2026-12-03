import { connection } from "next/server";
import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { fetchLeadDetail, parsePositiveIntId } from "@/lib/leads/detail";
import { ALLOWED_CHANNELS, type LeadChannel } from "@/lib/leads/filters";

const putChannelSchema = z.object({
  status_id: z.number().int().positive().nullable().optional(),
  status_raw: z.string().trim().max(120).nullable().optional(),
  account_id: z.number().int().positive().nullable().optional(),
  date_contacted: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date_contacted must be YYYY-MM-DD")
    .nullable()
    .optional(),
});

export async function PUT(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]/channels/[channel]">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { id: rawId, channel } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  if (!leadId) {
    return problems.badRequest("Invalid lead id.", "invalid_id");
  }
  if (!ALLOWED_CHANNELS.includes(channel as LeadChannel)) {
    return problems.badRequest("Invalid channel.", "invalid_channel");
  }

  const parsed = await readJsonBody(request, putChannelSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const body = parsed.data;

  try {
    const updated = await withUserTx(auth.user.id, async (client) => {
      const existsRes = await client.query<{ id: string | number }>(
        `select id from lead where id = $1 and deleted_at is null`,
        [leadId],
      );
      if (existsRes.rows.length === 0) {
        return null;
      }

      await client.query(
        `insert into lead_channel (
           lead_id, channel, status_id, status_raw, status_confidence,
           account_id, date_contacted, date_source, last_event_at
         )
         values ($1, $2, $3, $4, 'high', $5, $6::date, 'manual', now())
         on conflict (lead_id, channel) do update set
           status_id = coalesce($3, lead_channel.status_id),
           status_raw = coalesce($4, lead_channel.status_raw),
           account_id = case when $7 then $5 else lead_channel.account_id end,
           date_contacted = case when $8 then $6::date else lead_channel.date_contacted end,
           last_event_at = now(),
           updated_at = now()`,
        [
          leadId,
          channel,
          body.status_id ?? null,
          body.status_raw ?? null,
          body.account_id ?? null,
          body.date_contacted ?? null,
          body.account_id !== undefined,
          body.date_contacted !== undefined,
        ],
      );

      return fetchLeadDetail(client, leadId);
    });

    if (!updated) {
      return problems.notFound("Lead not found.");
    }
    return jsonResponse(request, updated, { cacheClass: "N" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update channel.";
    return problems.unprocessable(message, "channel_update_failed");
  }
}
