import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { decodeCursor, encodeCursor } from "@/lib/http/cursor";
import { parseQuery, problems } from "@/lib/http/problem";

const querySchema = z.object({
  state: z.enum(["open", "merged", "not_same"]).optional().default("open"),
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
  created_at: z.string(),
  id: z.number().int().positive(),
});

interface DuplicateListRow {
  id: string | number;
  reason: string;
  state: "open" | "merged" | "not_same";
  created_at: Date;
  lead_a_id: string | number;
  lead_a_name: string;
  lead_a_company: string | null;
  lead_a_email: string | null;
  lead_a_phone: string | null;
  lead_a_country: string | null;
  lead_a_status_label: string | null;
  lead_b_id: string | number;
  lead_b_name: string;
  lead_b_company: string | null;
  lead_b_email: string | null;
  lead_b_phone: string | null;
  lead_b_country: string | null;
  lead_b_status_label: string | null;
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const parsed = parseQuery(request, querySchema);
  if (!parsed.ok) return parsed.response;

  const q = parsed.data;
  const decodedCursor = q.cursor ? decodeCursor(q.cursor, cursorSchema) : null;
  if (q.cursor && !decodedCursor) {
    return problems.badRequest("Invalid cursor.", "invalid_cursor");
  }

  try {
    const payload = await withReadQuery(async (client) => {
      const conditions: string[] = [
        "dc.state = $1",
        "la.deleted_at is null",
        "lb.deleted_at is null",
      ];
      const values: unknown[] = [q.state];

      if (decodedCursor) {
        values.push(decodedCursor.created_at, decodedCursor.id);
        const cAt = `$${values.length - 1}`;
        const cId = `$${values.length}`;
        conditions.push(
          `(dc.created_at < ${cAt}::timestamptz or (dc.created_at = ${cAt}::timestamptz and dc.id < ${cId}))`,
        );
      }

      values.push(q.limit + 1);
      const limitParam = `$${values.length}`;

      const res = await client.query<DuplicateListRow>(
        `select
           dc.id,
           dc.reason,
           dc.state,
           dc.created_at,
           la.id as lead_a_id,
           la.display_name as lead_a_name,
           ca.name as lead_a_company,
           la.primary_email as lead_a_email,
           la.primary_phone as lead_a_phone,
           la.country_iso2 as lead_a_country,
           sa.label as lead_a_status_label,
           lb.id as lead_b_id,
           lb.display_name as lead_b_name,
           cb.name as lead_b_company,
           lb.primary_email as lead_b_email,
           lb.primary_phone as lead_b_phone,
           lb.country_iso2 as lead_b_country,
           sb.label as lead_b_status_label
         from duplicate_candidate dc
         join lead la on la.id = dc.lead_a_id
         join lead lb on lb.id = dc.lead_b_id
         left join company ca on ca.id = la.company_id
         left join company cb on cb.id = lb.company_id
         left join status sa on sa.id = la.overall_status_id
         left join status sb on sb.id = lb.overall_status_id
         where ${conditions.join(" and ")}
         order by dc.created_at desc, dc.id desc
         limit ${limitParam}`,
        values,
      );

      const hasMore = res.rows.length > q.limit;
      const slice = hasMore ? res.rows.slice(0, q.limit) : res.rows;
      const items = slice.map((r) => ({
        id: Number(r.id),
        reason: r.reason,
        state: r.state,
        created_at: r.created_at.toISOString(),
        lead_a: {
          id: Number(r.lead_a_id),
          display_name: r.lead_a_name,
          company_name: r.lead_a_company,
          primary_email: r.lead_a_email,
          primary_phone: r.lead_a_phone,
          country_iso2: r.lead_a_country,
          overall_status_label: r.lead_a_status_label,
        },
        lead_b: {
          id: Number(r.lead_b_id),
          display_name: r.lead_b_name,
          company_name: r.lead_b_company,
          primary_email: r.lead_b_email,
          primary_phone: r.lead_b_phone,
          country_iso2: r.lead_b_country,
          overall_status_label: r.lead_b_status_label,
        },
      }));

      const last = slice[slice.length - 1];
      const nextCursor =
        hasMore && last
          ? encodeCursor({
              created_at: last.created_at.toISOString(),
              id: Number(last.id),
            })
          : null;

      return { items, next_cursor: nextCursor };
    });

    return jsonResponse(request, payload, { cacheClass: "R" });
  } catch {
    return problems.internal("Failed to load duplicate candidates.");
  }
}
