import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { decodeCursor, encodeCursor } from "@/lib/http/cursor";
import { parseQuery, problems } from "@/lib/http/problem";

const followUpsQuerySchema = z.object({
  due_before: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  owner: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .optional(),
  account: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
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

const followUpCursorSchema = z.object({
  due_on: z.string(),
  id: z.number().int().positive(),
});

interface FollowUpRow {
  id: string | number;
  lead_id: string | number;
  lead_display_name: string;
  company_name: string | null;
  overall_status_label: string | null;
  account_id: string | number | null;
  account_name: string | null;
  owner_user_id: string | number | null;
  due_on: Date | string;
  note: string | null;
  last_activity_at: Date | string | null;
  created_at: Date;
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const parsed = parseQuery(request, followUpsQuerySchema);
  if (!parsed.ok) return parsed.response;

  const q = parsed.data;
  const decodedCursor = q.cursor ? decodeCursor(q.cursor, followUpCursorSchema) : null;
  if (q.cursor && !decodedCursor) {
    return problems.badRequest("Invalid cursor.", "invalid_cursor");
  }

  try {
    const payload = await withReadQuery(async (client) => {
      const conditions: string[] = ["f.state = 'open'", "l.deleted_at is null"];
      const values: unknown[] = [];
      const push = (v: unknown) => {
        values.push(v);
        return `$${values.length}`;
      };

      if (q.due_before) {
        conditions.push(`f.due_on <= ${push(q.due_before)}::date`);
      }
      if (q.owner !== undefined) {
        conditions.push(`l.owner_user_id = ${push(q.owner)}`);
      }
      if (q.account !== undefined) {
        conditions.push(`l.account_id = ${push(q.account)}`);
      }
      if (decodedCursor) {
        const pDue = push(decodedCursor.due_on);
        const pId = push(decodedCursor.id);
        conditions.push(`(f.due_on, f.id) > (${pDue}::date, ${pId}::bigint)`);
      }

      const pLimit = push(q.limit + 1);

      const res = await client.query<FollowUpRow>(
        `select
           f.id,
           f.lead_id,
           l.display_name as lead_display_name,
           co.name as company_name,
           st.label as overall_status_label,
           l.account_id,
           acc.name as account_name,
           l.owner_user_id,
           f.due_on,
           f.note,
           l.last_activity_at,
           f.created_at
         from follow_up f
         join lead l on l.id = f.lead_id
         left join company co on co.id = l.company_id
         left join status st on st.id = l.overall_status_id
         left join account acc on acc.id = l.account_id
         where ${conditions.join(" and ")}
         order by f.due_on asc, f.id asc
         limit ${pLimit}`,
        values,
      );

      const hasMore = res.rows.length > q.limit;
      const rows = hasMore ? res.rows.slice(0, q.limit) : res.rows;
      const items = rows.map((row) => ({
        id: Number(row.id),
        lead_id: Number(row.lead_id),
        lead_display_name: row.lead_display_name,
        company_name: row.company_name,
        overall_status_label: row.overall_status_label,
        account_id: row.account_id !== null ? Number(row.account_id) : null,
        account_name: row.account_name,
        owner_user_id: row.owner_user_id !== null ? Number(row.owner_user_id) : null,
        due_on:
          row.due_on instanceof Date
            ? row.due_on.toISOString().slice(0, 10)
            : String(row.due_on).slice(0, 10),
        note: row.note,
        last_activity_at:
          row.last_activity_at instanceof Date
            ? row.last_activity_at.toISOString()
            : row.last_activity_at,
        created_at:
          row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      }));

      const last = items[items.length - 1];
      const next = hasMore && last ? encodeCursor({ due_on: last.due_on, id: last.id }) : null;
      return { items, next };
    });

    return jsonResponse(request, payload, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to load follow-ups.");
  }
}
