import { connection } from "next/server";
import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { fetchLeadDetail, parsePositiveIntId } from "@/lib/leads/detail";

const patchContactSchema = z
  .object({
    label: z.string().trim().max(80).nullable().optional(),
    is_primary: z.boolean().optional(),
  })
  .refine((d) => d.label !== undefined || d.is_primary !== undefined, "Provide label or is_primary.");

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]/contacts/[cid]">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId, cid: rawCid } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  const cid = parsePositiveIntId(rawCid);
  if (!leadId || !cid) {
    return problems.badRequest("Invalid lead or contact id.", "invalid_id");
  }

  const parsed = await readJsonBody(request, patchContactSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const updated = await withUserTx(auth.user.id, async (client) => {
      const existing = await client.query<{ kind: string; label: string | null; is_primary: boolean }>(
        `select kind, label, is_primary from contact_point where id = $1 and lead_id = $2`,
        [cid, leadId],
      );
      if (existing.rows.length === 0) return null;

      const row = existing.rows[0];
      if (parsed.data.is_primary === true) {
        await client.query(
          `update contact_point set is_primary = false where lead_id = $1 and kind = $2 and is_primary and id <> $3`,
          [leadId, row.kind, cid],
        );
      }

      await client.query(
        `update contact_point
         set label = $1, is_primary = $2
         where id = $3 and lead_id = $4`,
        [
          parsed.data.label !== undefined ? parsed.data.label : row.label,
          parsed.data.is_primary !== undefined ? parsed.data.is_primary : row.is_primary,
          cid,
          leadId,
        ],
      );

      return fetchLeadDetail(client, leadId);
    });

    if (!updated) return problems.notFound("Contact not found.");
    return jsonResponse(request, updated, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to update contact.");
  }
}

export async function DELETE(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]/contacts/[cid]">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId, cid: rawCid } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  const cid = parsePositiveIntId(rawCid);
  if (!leadId || !cid) {
    return problems.badRequest("Invalid lead or contact id.", "invalid_id");
  }

  try {
    const updated = await withUserTx(auth.user.id, async (client) => {
      const del = await client.query<{ id: string | number }>(
        `delete from contact_point where id = $1 and lead_id = $2 returning id`,
        [cid, leadId],
      );
      if (del.rows.length === 0) return null;
      return fetchLeadDetail(client, leadId);
    });

    if (!updated) return problems.notFound("Contact not found.");
    return jsonResponse(request, updated, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to delete contact.");
  }
}
