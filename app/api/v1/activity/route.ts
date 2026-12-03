import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { decodeCursor, encodeCursor } from "@/lib/http/cursor";
import { parseQuery, problems } from "@/lib/http/problem";

export const activityQuerySchema = z.object({
  user: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .optional(),
  lead: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .optional(),
  type: z.string().trim().min(1).max(80).optional(),
  batch: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .refine((n) => n >= 1 && n <= 100)
    .optional()
    .default(50),
  cursor: z.string().max(256).optional(),
});

const cursorSchema = z.object({
  at: z.string(),
  id: z.number().int().positive(),
});

interface ActivityRow {
  id: string | number;
  at: Date;
  user_id: string | number | null;
  user_name: string | null;
  lead_id: string | number | null;
  lead_display_name: string | null;
  import_batch_id: string | number | null;
  event_type: string;
  field: string | null;
  sentence: string;
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const parsed = parseQuery(request, activityQuerySchema);
  if (!parsed.ok) return parsed.response;

  const q = parsed.data;
  const decodedCursor = q.cursor ? decodeCursor(q.cursor, cursorSchema) : null;
  if (q.cursor && !decodedCursor) {
    return problems.badRequest("Invalid cursor.", "invalid_cursor");
  }

  try {
    const payload = await withReadQuery(async (client) => {
      const conditions: string[] = [];
      const values: unknown[] = [];
      const push = (v: unknown) => {
        values.push(v);
        return `$${values.length}`;
      };

      if (q.user !== undefined) {
        conditions.push(`a.user_id = ${push(q.user)}`);
      }
      if (q.lead !== undefined) {
        conditions.push(`a.lead_id = ${push(q.lead)}`);
      }
      if (q.type) {
        conditions.push(`a.event_type = ${push(q.type)}`);
      }
      if (q.batch !== undefined) {
        conditions.push(`a.import_batch_id = ${push(q.batch)}`);
      }
      if (q.from) {
        conditions.push(`a.at >= ${push(`${q.from}T00:00:00Z`)}::timestamptz`);
      }
      if (q.to) {
        conditions.push(`a.at <= ${push(`${q.to}T23:59:59.999Z`)}::timestamptz`);
      }
      if (decodedCursor) {
        const cAt = push(decodedCursor.at);
        const cId = push(decodedCursor.id);
        conditions.push(
          `(a.at < ${cAt}::timestamptz or (a.at = ${cAt}::timestamptz and a.id < ${cId}))`,
        );
      }

      const whereSql =
        conditions.length > 0 ? `where ${conditions.join(" and ")}` : "";
      const limitParam = push(q.limit + 1);

      const res = await client.query<ActivityRow>(
        `select
           a.id,
           a.at,
           a.user_id,
           u.name as user_name,
           a.lead_id,
           l.display_name as lead_display_name,
           a.import_batch_id,
           a.event_type,
           a.field,
           a.sentence
         from activity_log a
         left join app_user u on u.id = a.user_id
         left join lead l on l.id = a.lead_id
         ${whereSql}
         order by a.at desc, a.id desc
         limit ${limitParam}`,
        values,
      );

      const actorsRes = await client.query<{ id: string | number; name: string }>(
        "select id, name from app_user order by name",
      );
      const typesRes = await client.query<{ event_type: string }>(
        "select distinct event_type from activity_log order by event_type",
      );

      const hasMore = res.rows.length > q.limit;
      const slice = hasMore ? res.rows.slice(0, q.limit) : res.rows;
      const items = slice.map((r) => ({
        id: Number(r.id),
        at: r.at.toISOString(),
        user_id: r.user_id !== null ? Number(r.user_id) : null,
        user_name: r.user_name,
        lead_id: r.lead_id !== null ? Number(r.lead_id) : null,
        lead_display_name: r.lead_display_name,
        import_batch_id:
          r.import_batch_id !== null ? Number(r.import_batch_id) : null,
        event_type: r.event_type,
        field: r.field,
        sentence: r.sentence,
      }));

      const last = slice[slice.length - 1];
      const nextCursor =
        hasMore && last
          ? encodeCursor({ at: last.at.toISOString(), id: Number(last.id) })
          : null;

      return {
        items,
        next_cursor: nextCursor,
        actors: actorsRes.rows.map((u) => ({ id: Number(u.id), name: u.name })),
        event_types: typesRes.rows.map((t) => t.event_type),
      };
    });

    return jsonResponse(request, payload, { cacheClass: "R" });
  } catch {
    return problems.internal("Failed to load activity log.");
  }
}
