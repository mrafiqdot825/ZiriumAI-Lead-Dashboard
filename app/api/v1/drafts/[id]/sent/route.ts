import { connection } from "next/server";
import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { parsePositiveIntId } from "@/lib/leads/detail";

const markSentSchema = z
  .object({
    status_id: z.number().int().positive().nullable().optional(),
    next_follow_up_on: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "next_follow_up_on must be YYYY-MM-DD")
      .nullable()
      .optional(),
    follow_up_note: z.string().trim().max(500).nullable().optional(),
  })
  .optional()
  .default({});

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/drafts/[id]/sent">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const draftId = parsePositiveIntId(rawId);
  if (!draftId) return problems.badRequest("Invalid draft id.", "invalid_id");

  const rawText = await request.text();
  let input: {
    status_id?: number | null;
    next_follow_up_on?: string | null;
    follow_up_note?: string | null;
  } = {};

  if (rawText.trim().length > 0) {
    const parsed = await readJsonBody(
      new Request(request.url, { method: "POST", headers: request.headers, body: rawText }),
      markSentSchema,
    );
    if (!parsed.ok) return parsed.response;
    input = parsed.data;
  }

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      // 1. Atomic conditional update prevents double-click from writing two interactions
      const upd = await client.query<{
        id: string | number;
        lead_id: string | number;
        rule_id: string | number | null;
        account_id: string | number | null;
        channel: string;
        body: string;
        sent_at: Date;
      }>(
        `update draft
         set state = 'sent', sent_at = now(), sent_by = $2
         where id = $1 and state in ('draft', 'ready')
         returning id, lead_id, rule_id, account_id, channel, body, sent_at`,
        [draftId, auth.user.id],
      );

      if (upd.rows.length === 0) {
        const check = await client.query<{ state: string }>(
          `select state from draft where id = $1`,
          [draftId],
        );
        if (check.rows.length === 0) return { kind: "not_found" as const };
        return { kind: "already_sent" as const, state: check.rows[0].state };
      }

      const d = upd.rows[0];
      const leadId = Number(d.lead_id);
      const accountId = d.account_id !== null ? Number(d.account_id) : null;

      // Resolve status_id from request or rule default
      let nextStatusId: number | null = input.status_id ?? null;
      if (nextStatusId === null && d.rule_id !== null) {
        const ruleRes = await client.query<{ status_after_send_id: number | null }>(
          `select status_after_send_id from rule where id = $1`,
          [Number(d.rule_id)],
        );
        nextStatusId = ruleRes.rows[0]?.status_after_send_id ?? null;
      }

      // 2. Insert outgoing interaction (records manual send)
      await client.query(
        `insert into interaction (lead_id, account_id, channel, direction, kind, body, created_by)
         values ($1, $2, $3, 'out', 'message', $4, $5)`,
        [leadId, accountId, d.channel, d.body, auth.user.id],
      );

      // 3. Upsert lead_channel so last_activity_at & overall_status refresh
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
        [leadId, d.channel, nextStatusId, accountId],
      );

      // 4. Optional next follow-up
      if (input.next_follow_up_on) {
        await client.query(
          `update follow_up set state = 'skipped', closed_at = now()
           where lead_id = $1 and state = 'open'`,
          [leadId],
        );
        await client.query(
          `insert into follow_up (lead_id, due_on, note, created_by)
           values ($1, $2::date, $3, $4)`,
          [leadId, input.next_follow_up_on, input.follow_up_note ?? null, auth.user.id],
        );
      }

      return {
        kind: "ok" as const,
        result: {
          id: Number(d.id),
          lead_id: leadId,
          state: "sent",
          sent_at: d.sent_at instanceof Date ? d.sent_at.toISOString() : String(d.sent_at),
          status_id: nextStatusId,
        },
      };
    });

    if (outcome.kind === "not_found") return problems.notFound("Draft not found.");
    if (outcome.kind === "already_sent") {
      return problems.conflict(
        `Draft #${draftId} cannot be marked sent (current state: ${outcome.state}).`,
        "already_sent",
      );
    }

    return jsonResponse(request, outcome.result, { cacheClass: "N" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to mark draft sent.";
    return problems.unprocessable(message, "draft_mark_sent_failed");
  }
}
