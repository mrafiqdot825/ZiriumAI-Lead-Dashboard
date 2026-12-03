import { connection } from "next/server";
import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { parsePositiveIntId } from "@/lib/leads/detail";

const patchFollowUpSchema = z
  .object({
    state: z.enum(["done", "skipped"]).optional(),
    snooze_to: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "snooze_to must be YYYY-MM-DD")
      .optional(),
    note: z.string().trim().max(1000).nullable().optional(),
  })
  .refine(
    (d) => (d.state !== undefined) !== (d.snooze_to !== undefined),
    "Provide either state (done|skipped) or snooze_to (YYYY-MM-DD).",
  );

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/v1/follow-ups/[id]">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const followUpId = parsePositiveIntId(rawId);
  if (!followUpId) return problems.badRequest("Invalid follow-up id.", "invalid_id");

  const parsed = await readJsonBody(request, patchFollowUpSchema);
  if (!parsed.ok) return parsed.response;

  const input = parsed.data;

  try {
    const result = await withUserTx(auth.user.id, async (client) => {
      if (input.state) {
        const res = await client.query<{ id: string | number; lead_id: string | number; state: string }>(
          `update follow_up
           set state = $1, closed_at = now()
           where id = $2 and state = 'open'
           returning id, lead_id, state`,
          [input.state, followUpId],
        );
        if (res.rows.length === 0) return null;
        return {
          id: Number(res.rows[0].id),
          lead_id: Number(res.rows[0].lead_id),
          state: res.rows[0].state,
        };
      }

      // Snooze: close current open follow-up and open a new one on snooze_to in the same transaction
      const closed = await client.query<{
        id: string | number;
        lead_id: string | number;
        note: string | null;
      }>(
        `update follow_up
         set state = 'skipped', closed_at = now()
         where id = $1 and state = 'open'
         returning id, lead_id, note`,
        [followUpId],
      );
      if (closed.rows.length === 0) return null;

      const leadId = Number(closed.rows[0].lead_id);
      const nextNote = input.note !== undefined ? input.note : closed.rows[0].note;

      const inserted = await client.query<{
        id: string | number;
        due_on: Date | string;
        note: string | null;
      }>(
        `insert into follow_up (lead_id, due_on, note, created_by)
         values ($1, $2::date, $3, $4)
         returning id, due_on, note`,
        [leadId, input.snooze_to, nextNote, auth.user.id],
      );

      const nextRow = inserted.rows[0];
      return {
        id: Number(nextRow.id),
        lead_id: leadId,
        state: "open",
        due_on:
          nextRow.due_on instanceof Date
            ? nextRow.due_on.toISOString().slice(0, 10)
            : String(nextRow.due_on).slice(0, 10),
        note: nextRow.note,
      };
    });

    if (!result) return problems.notFound("Open follow-up not found.");
    return jsonResponse(request, result, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to update follow-up.");
  }
}
