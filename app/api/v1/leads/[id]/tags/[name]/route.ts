import { connection } from "next/server";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";
import { fetchLeadDetail, parsePositiveIntId } from "@/lib/leads/detail";

function normalizeTagName(raw: string): string | null {
  const cleaned = decodeURIComponent(raw).trim().toLowerCase();
  if (!cleaned || cleaned.length > 64) return null;
  return cleaned;
}

export async function PUT(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]/tags/[name]">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId, name: rawName } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  const tagName = normalizeTagName(rawName);
  if (!leadId || !tagName) {
    return problems.badRequest("Invalid lead id or tag name.", "invalid_params");
  }

  try {
    const lead = await withUserTx(auth.user.id, async (client) => {
      const exists = await client.query<{ id: string | number }>(
        `select id from lead where id = $1 and deleted_at is null`,
        [leadId],
      );
      if (exists.rows.length === 0) return null;

      await client.query(`insert into tag (name) values ($1) on conflict (name) do nothing`, [
        tagName,
      ]);
      const tagRes = await client.query<{ id: string | number }>(
        `select id from tag where name = $1`,
        [tagName],
      );
      await client.query(
        `insert into lead_tag (lead_id, tag_id) values ($1, $2) on conflict do nothing`,
        [leadId, Number(tagRes.rows[0].id)],
      );

      return fetchLeadDetail(client, leadId);
    });

    if (!lead) return problems.notFound("Lead not found.");
    return jsonResponse(request, lead, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to add tag.");
  }
}

export async function DELETE(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]/tags/[name]">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId, name: rawName } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  const tagName = normalizeTagName(rawName);
  if (!leadId || !tagName) {
    return problems.badRequest("Invalid lead id or tag name.", "invalid_params");
  }

  try {
    const lead = await withUserTx(auth.user.id, async (client) => {
      await client.query(
        `delete from lead_tag lt
         using tag t
         where lt.tag_id = t.id and lt.lead_id = $1 and t.name = $2`,
        [leadId, tagName],
      );
      return fetchLeadDetail(client, leadId);
    });

    if (!lead) return problems.notFound("Lead not found.");
    return jsonResponse(request, lead, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to remove tag.");
  }
}
