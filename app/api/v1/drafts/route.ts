import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { decodeCursor, encodeCursor } from "@/lib/http/cursor";
import { parseQuery, problems } from "@/lib/http/problem";
import { ALLOWED_CHANNELS } from "@/lib/leads/filters";

const listDraftsQuerySchema = z.object({
  state: z.enum(["draft", "ready", "sent", "skipped", "open"]).optional().default("open"),
  due_before: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  channel: z.enum(ALLOWED_CHANNELS).optional(),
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

const draftCursorSchema = z.object({
  due_on: z.string(),
  id: z.number().int().positive(),
});

interface DraftRow {
  id: string | number;
  lead_id: string | number;
  lead_display_name: string;
  company_name: string | null;
  country_iso2: string | null;
  rule_id: string | number | null;
  rule_name: string | null;
  status_after_send_id: number | null;
  template_id: string | number | null;
  template_name: string | null;
  max_len: number | null;
  account_id: string | number | null;
  account_name: string | null;
  channel: string;
  due_on: Date | string;
  body: string;
  char_count: number;
  state: "draft" | "ready" | "sent" | "skipped";
  created_at: Date;
  sent_at: Date | null;
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const parsed = parseQuery(request, listDraftsQuerySchema);
  if (!parsed.ok) return parsed.response;

  const q = parsed.data;
  const decodedCursor = q.cursor ? decodeCursor(q.cursor, draftCursorSchema) : null;
  if (q.cursor && !decodedCursor) {
    return problems.badRequest("Invalid cursor.", "invalid_cursor");
  }

  try {
    const payload = await withReadQuery(async (client) => {
      const conditions: string[] = ["l.deleted_at is null"];
      const values: unknown[] = [];
      const push = (v: unknown) => {
        values.push(v);
        return `$${values.length}`;
      };

      if (q.state === "open") {
        conditions.push("d.state in ('draft', 'ready')");
      } else {
        conditions.push(`d.state = ${push(q.state)}`);
      }
      if (q.due_before) {
        conditions.push(`d.due_on <= ${push(q.due_before)}::date`);
      }
      if (q.channel) {
        conditions.push(`d.channel = ${push(q.channel)}`);
      }
      if (q.account !== undefined) {
        conditions.push(`d.account_id = ${push(q.account)}`);
      }
      if (decodedCursor) {
        const pDue = push(decodedCursor.due_on);
        const pId = push(decodedCursor.id);
        conditions.push(`(d.due_on, d.id) > (${pDue}::date, ${pId}::bigint)`);
      }

      const pLimit = push(q.limit + 1);

      const res = await client.query<DraftRow>(
        `select
           d.id,
           d.lead_id,
           l.display_name as lead_display_name,
           co.name as company_name,
           l.country_iso2,
           d.rule_id,
           r.name as rule_name,
           r.status_after_send_id,
           d.template_id,
           t.name as template_name,
           t.max_len,
           d.account_id,
           acc.name as account_name,
           d.channel,
           d.due_on,
           d.body,
           d.char_count,
           d.state,
           d.created_at,
           d.sent_at
         from draft d
         join lead l on l.id = d.lead_id
         left join company co on co.id = l.company_id
         left join rule r on r.id = d.rule_id
         left join template t on t.id = d.template_id
         left join account acc on acc.id = d.account_id
         where ${conditions.join(" and ")}
         order by d.due_on asc, d.id asc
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
        country_iso2: row.country_iso2,
        rule_id: row.rule_id !== null ? Number(row.rule_id) : null,
        rule_name: row.rule_name,
        status_after_send_id: row.status_after_send_id,
        template_id: row.template_id !== null ? Number(row.template_id) : null,
        template_name: row.template_name,
        max_len: row.max_len,
        account_id: row.account_id !== null ? Number(row.account_id) : null,
        account_name: row.account_name,
        channel: row.channel,
        due_on:
          row.due_on instanceof Date ? row.due_on.toISOString().slice(0, 10) : String(row.due_on).slice(0, 10),
        body: row.body,
        char_count: row.char_count,
        state: row.state,
        created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
        sent_at: row.sent_at instanceof Date ? row.sent_at.toISOString() : row.sent_at,
      }));

      const last = items[items.length - 1];
      const next = hasMore && last ? encodeCursor({ due_on: last.due_on, id: last.id }) : null;
      return { items, next };
    });

    // Always Class N (no-store) so a stale queue never causes a double send
    return jsonResponse(request, payload, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to load draft queue.");
  }
}
