import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import type { TimelineItem } from "@/lib/api/types";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { decodeCursor, encodeCursor } from "@/lib/http/cursor";
import { parseQuery, problems } from "@/lib/http/problem";
import { parsePositiveIntId } from "@/lib/leads/detail";

const timelineQuerySchema = z.object({
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .refine((n) => n >= 1 && n <= 100, "limit must be 1..100")
    .optional()
    .default(30),
  cursor: z.string().max(512).optional(),
});

const timelineCursorSchema = z.object({
  at: z.string(),
  t: z.enum(["interaction", "activity"]),
  id: z.number().int().positive(),
});

interface TimelineRow {
  item_type: "interaction" | "activity";
  id: string | number;
  at: Date | string;
  actor_name: string | null;
  channel: string | null;
  direction: "out" | "in" | "internal" | null;
  kind: "message" | "reply" | "note" | "meeting" | "call" | null;
  body: string | null;
  event_type: string | null;
  sentence: string | null;
}

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]/timeline">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) {
    return auth.response;
  }

  const { id: rawId } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  if (!leadId) {
    return problems.badRequest("Invalid lead id.", "invalid_id");
  }

  const parsed = parseQuery(request, timelineQuerySchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const decodedCursor = parsed.data.cursor
    ? decodeCursor(parsed.data.cursor, timelineCursorSchema)
    : null;
  if (parsed.data.cursor && !decodedCursor) {
    return problems.badRequest("Invalid timeline cursor.", "invalid_cursor");
  }

  const limit = parsed.data.limit;

  try {
    const payload = await withReadQuery(async (client) => {
      const values: unknown[] = [leadId];
      let cursorWhere = "";
      if (decodedCursor) {
        values.push(decodedCursor.at, decodedCursor.t, decodedCursor.id);
        cursorWhere = `where (e.at, e.item_type, e.id) < ($2::timestamptz, $3::text, $4::bigint)`;
      }
      values.push(limit + 1);
      const limitParam = `$${values.length}`;

      const res = await client.query<TimelineRow>(
        `with combined as (
           select
             'interaction'::text as item_type,
             i.id,
             i.happened_at as at,
             u.name as actor_name,
             i.channel,
             i.direction,
             i.kind,
             i.body,
             null::text as event_type,
             null::text as sentence
           from interaction i
           left join app_user u on u.id = i.created_by
           where i.lead_id = $1

           union all

           select
             'activity'::text as item_type,
             a.id,
             a.at,
             u.name as actor_name,
             null::text as channel,
             null::text as direction,
             null::text as kind,
             null::text as body,
             a.event_type,
             a.sentence
           from activity_log a
           left join app_user u on u.id = a.user_id
           where a.lead_id = $1
         )
         select *
         from combined e
         ${cursorWhere}
         order by e.at desc, e.item_type desc, e.id desc
         limit ${limitParam}`,
        values,
      );

      const hasMore = res.rows.length > limit;
      const rows = hasMore ? res.rows.slice(0, limit) : res.rows;

      const items: TimelineItem[] = rows.map((r) => {
        const atIso = r.at instanceof Date ? r.at.toISOString() : String(r.at);
        if (r.item_type === "interaction") {
          return {
            item_type: "interaction",
            id: Number(r.id),
            at: atIso,
            actor_name: r.actor_name,
            channel: r.channel ?? undefined,
            direction: r.direction ?? undefined,
            kind: r.kind ?? undefined,
            body: r.body,
          };
        }
        return {
          item_type: "activity",
          id: Number(r.id),
          at: atIso,
          actor_name: r.actor_name,
          event_type: r.event_type ?? undefined,
          sentence: r.sentence ?? undefined,
        };
      });

      const last = items[items.length - 1];
      const next =
        hasMore && last
          ? encodeCursor({ at: last.at, t: last.item_type, id: last.id })
          : null;

      return { items, next };
    });

    return jsonResponse(request, payload, { cacheClass: "R" });
  } catch {
    return problems.internal("Failed to load lead timeline.");
  }
}
