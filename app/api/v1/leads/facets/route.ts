import { connection } from "next/server";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { parseQuery, problems } from "@/lib/http/problem";
import { buildLeadWhereClause, leadFilterQuerySchema } from "@/lib/leads/filters";

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = parseQuery(request, leadFilterQuerySchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const filters = parsed.data;

  try {
    const data = await withReadQuery(async (client) => {
      const { whereSql, values } = buildLeadWhereClause(filters);

      const [byStatusRes, byCountryRes, byOwnerRes] = await Promise.all([
        client.query<{ overall_status_id: number; cnt: number }>(
          `select l.overall_status_id, count(*)::int as cnt
           from lead l
           where ${whereSql} and l.overall_status_id is not null
           group by l.overall_status_id
           order by cnt desc`,
          values,
        ),
        client.query<{ country_iso2: string; cnt: number }>(
          `select l.country_iso2, count(*)::int as cnt
           from lead l
           where ${whereSql} and l.country_iso2 is not null
           group by l.country_iso2
           order by cnt desc
           limit 30`,
          values,
        ),
        client.query<{ owner_user_id: string | number; cnt: number }>(
          `select l.owner_user_id, count(*)::int as cnt
           from lead l
           where ${whereSql} and l.owner_user_id is not null
           group by l.owner_user_id
           order by cnt desc`,
          values,
        ),
      ]);

      return {
        by_status: byStatusRes.rows.map((r) => ({
          id: Number(r.overall_status_id),
          count: r.cnt,
        })),
        by_country: byCountryRes.rows.map((r) => ({
          code: r.country_iso2,
          count: r.cnt,
        })),
        by_owner: byOwnerRes.rows.map((r) => ({
          id: Number(r.owner_user_id),
          count: r.cnt,
        })),
      };
    });

    return jsonResponse(request, data, { cacheClass: "S" });
  } catch {
    return problems.internal("Failed to load lead facets.");
  }
}
