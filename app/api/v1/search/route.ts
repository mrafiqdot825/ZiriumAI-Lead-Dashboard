import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { parseQuery, problems } from "@/lib/http/problem";

const searchQuerySchema = z.object({
  q: z.string().trim().max(120).default(""),
});

interface SearchRow {
  id: string | number;
  display_name: string;
  company_name: string | null;
  primary_email: string | null;
  primary_phone: string | null;
  overall_status_label: string | null;
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = parseQuery(request, searchQuerySchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const q = parsed.data.q;
  if (q.length < 3) {
    return jsonResponse(request, { items: [] }, { cacheClass: "S" });
  }

  const pattern = `%${q.toLowerCase()}%`;

  try {
    const items = await withReadQuery(async (client) => {
      const res = await client.query<SearchRow>(
        `select
           l.id,
           l.display_name,
           co.name as company_name,
           l.primary_email,
           l.primary_phone,
           st.label as overall_status_label
         from lead l
         left join company co on co.id = l.company_id
         left join status st on st.id = l.overall_status_id
         where l.deleted_at is null
           and (
             l.full_name_norm ilike $1
             or l.display_name ilike $1
             or exists (
               select 1 from contact_point cp
               where cp.lead_id = l.id
                 and cp.kind in ('email', 'phone')
                 and cp.value_norm ilike $1
             )
           )
         order by l.id desc
         limit 8`,
        [pattern],
      );

      return res.rows.map((r) => ({
        id: Number(r.id),
        display_name: r.display_name,
        company_name: r.company_name,
        primary_email: r.primary_email,
        primary_phone: r.primary_phone,
        overall_status_label: r.overall_status_label,
      }));
    });

    return jsonResponse(request, { items }, { cacheClass: "S" });
  } catch {
    return problems.internal("Search query failed.");
  }
}
