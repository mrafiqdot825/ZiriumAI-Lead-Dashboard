import { connection } from "next/server";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: ADMIN_ONLY_ROLES });
  if (!auth.ok) return auth.response;

  try {
    const items = await withReadQuery(async (client) => {
      const res = await client.query<{
        id: string | number;
        name: string;
        lead_count: number;
      }>(
        `select t.id, t.name, count(lt.lead_id)::int as lead_count
         from tag t
         left join lead_tag lt on lt.tag_id = t.id
         group by t.id, t.name
         order by t.name asc`,
      );
      return res.rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        lead_count: r.lead_count,
      }));
    });

    return jsonResponse(request, { items }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to load tags.");
  }
}
