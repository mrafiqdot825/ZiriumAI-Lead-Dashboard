import { connection } from "next/server";
import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { ALLOWED_CHANNELS } from "@/lib/leads/filters";

const bulkActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("set_owner"),
    owner_user_id: z.number().int().positive().nullable(),
  }),
  z.object({
    action: z.literal("set_account"),
    account_id: z.number().int().positive().nullable(),
  }),
  z.object({
    action: z.literal("add_tag"),
    tag: z.string().trim().min(1).max(64),
  }),
  z.object({
    action: z.literal("remove_tag"),
    tag: z.string().trim().min(1).max(64),
  }),
  z.object({
    action: z.literal("set_channel_status"),
    channel: z.enum(ALLOWED_CHANNELS),
    status_id: z.number().int().positive(),
  }),
  z.object({
    action: z.literal("set_do_not_contact"),
    do_not_contact: z.boolean(),
  }),
  z.object({
    action: z.literal("set_follow_up"),
    due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    note: z.string().trim().max(500).optional(),
  }),
]);

const bulkBodySchema = z
  .object({
    lead_ids: z.array(z.number().int().positive()).min(1).max(200),
  })
  .and(bulkActionSchema);

export async function POST(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = await readJsonBody(request, bulkBodySchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const body = parsed.data;
  const uniqueSortedIds = Array.from(new Set(body.lead_ids)).sort((a, b) => a - b);

  try {
    const result = await withUserTx(auth.user.id, async (client) => {
      await client.query("select set_config('app.bulk', 'on', true)");

      const lockedRes = await client.query<{ id: string | number }>(
        `select id
         from lead
         where id = any($1::bigint[]) and deleted_at is null
         order by id
         for update`,
        [uniqueSortedIds],
      );

      const activeIds = lockedRes.rows.map((r) => Number(r.id));
      const activeSet = new Set(activeIds);

      if (activeIds.length > 0) {
        let summaryDetail = "";

        if (body.action === "set_owner") {
          await client.query(
            `update lead set owner_user_id = $1 where id = any($2::bigint[])`,
            [body.owner_user_id, activeIds],
          );
          summaryDetail = `assigned owner on ${activeIds.length} leads`;
        } else if (body.action === "set_account") {
          await client.query(
            `update lead set account_id = $1 where id = any($2::bigint[])`,
            [body.account_id, activeIds],
          );
          summaryDetail = `updated account on ${activeIds.length} leads`;
        } else if (body.action === "add_tag") {
          const normalizedTag = body.tag.toLowerCase();
          await client.query(
            `insert into tag (name) values ($1) on conflict (name) do nothing`,
            [normalizedTag],
          );
          const tagRes = await client.query<{ id: string | number }>(
            `select id from tag where name = $1`,
            [normalizedTag],
          );
          const tagId = Number(tagRes.rows[0].id);
          await client.query(
            `insert into lead_tag (lead_id, tag_id)
             select unnest($1::bigint[]), $2
             on conflict do nothing`,
            [activeIds, tagId],
          );
          summaryDetail = `added tag "${normalizedTag}" to ${activeIds.length} leads`;
        } else if (body.action === "remove_tag") {
          const normalizedTag = body.tag.toLowerCase();
          await client.query(
            `delete from lead_tag lt
             using tag t
             where lt.tag_id = t.id
               and t.name = $1
               and lt.lead_id = any($2::bigint[])`,
            [normalizedTag, activeIds],
          );
          summaryDetail = `removed tag "${normalizedTag}" from ${activeIds.length} leads`;
        } else if (body.action === "set_channel_status") {
          await client.query(
            `insert into lead_channel (lead_id, channel, status_id, date_source, last_event_at)
             select unnest($1::bigint[]), $2, $3, 'manual', now()
             on conflict (lead_id, channel) do update
               set status_id = excluded.status_id,
                   last_event_at = now(),
                   updated_at = now()`,
            [activeIds, body.channel, body.status_id],
          );
          summaryDetail = `updated ${body.channel} status on ${activeIds.length} leads`;
        } else if (body.action === "set_do_not_contact") {
          await client.query(
            `update lead set do_not_contact = $1 where id = any($2::bigint[])`,
            [body.do_not_contact, activeIds],
          );
          summaryDetail = body.do_not_contact
            ? `marked ${activeIds.length} leads as do-not-contact`
            : `cleared do-not-contact on ${activeIds.length} leads`;
        } else if (body.action === "set_follow_up") {
          await client.query(
            `update follow_up
             set state = 'skipped', closed_at = now()
             where state = 'open' and lead_id = any($1::bigint[])`,
            [activeIds],
          );
          await client.query(
            `insert into follow_up (lead_id, due_on, note, created_by)
             select unnest($1::bigint[]), $2::date, $3, $4`,
            [activeIds, body.due_on, body.note ?? null, auth.user.id],
          );
          summaryDetail = `set follow-up ${body.due_on} on ${activeIds.length} leads`;
        }

        await client.query(
          `insert into activity_log (user_id, event_type, new_value, sentence)
           values ($1, 'bulk_update', $2::jsonb, $3)`,
          [
            auth.user.id,
            JSON.stringify({ action: body.action, count: activeIds.length }),
            `${auth.user.name} ${summaryDetail}.`,
          ],
        );
      }

      const results = uniqueSortedIds.map((id) =>
        activeSet.has(id)
          ? { id, ok: true }
          : { id, ok: false, reason: "Lead not found or deleted." },
      );

      return {
        updated: activeIds.length,
        results,
      };
    });

    return jsonResponse(request, result, { cacheClass: "N" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bulk update failed.";
    return problems.unprocessable(message, "bulk_update_failed");
  }
}
