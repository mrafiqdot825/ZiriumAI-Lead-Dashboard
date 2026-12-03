import { connection } from "next/server";
import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { fetchLeadDetail, parsePositiveIntId } from "@/lib/leads/detail";
import { normalizeEmail, normalizePhone } from "@/lib/leads/normalize";

const addContactSchema = z.object({
  kind: z.enum(["email", "phone", "whatsapp", "instagram", "facebook", "website", "other"]),
  value: z.string().trim().min(1).max(320),
  label: z.string().trim().max(80).nullable().optional(),
  is_primary: z.boolean().optional().default(false),
});

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/leads/[id]/contacts">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { id: rawId } = await ctx.params;
  const leadId = parsePositiveIntId(rawId);
  if (!leadId) {
    return problems.badRequest("Invalid lead id.", "invalid_id");
  }

  const parsed = await readJsonBody(request, addContactSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const { kind, value, label, is_primary } = parsed.data;

  let valueNorm = value.trim().toLowerCase();
  let isGeneric = false;
  let keyStrong = false;
  let flags: string[] = [];

  if (kind === "email") {
    const n = normalizeEmail(value);
    if (!n) return problems.badRequest("Invalid email address.", "invalid_email");
    valueNorm = n.value_norm;
    isGeneric = n.generic;
    keyStrong = n.strong;
    flags = n.flags;
  } else if (kind === "phone" || kind === "whatsapp") {
    const n = normalizePhone(value);
    if (!n) return problems.badRequest("Invalid phone number.", "invalid_phone");
    valueNorm = n.value_norm;
    isGeneric = false;
    keyStrong = n.strong;
    flags = n.flags;
  } else if (kind === "instagram") {
    valueNorm = value.trim().replace(/^@/, "").toLowerCase();
    keyStrong = true;
  }

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const exists = await client.query<{ id: string | number }>(
        `select id from lead where id = $1 and deleted_at is null`,
        [leadId],
      );
      if (exists.rows.length === 0) {
        return { kind: "not_found" as const };
      }

      if (keyStrong) {
        const conflict = await client.query<{ lead_id: string | number }>(
          `select lead_id
           from contact_point
           where is_strong and kind = $1 and value_norm = $2 and lead_id <> $3
           limit 1`,
          [kind, valueNorm, leadId],
        );
        if (conflict.rows.length > 0) {
          return {
            kind: "conflict" as const,
            conflictLeadId: Number(conflict.rows[0].lead_id),
          };
        }
      }

      if (is_primary) {
        await client.query(
          `update contact_point set is_primary = false where lead_id = $1 and kind = $2 and is_primary`,
          [leadId, kind],
        );
      }

      await client.query(
        `insert into contact_point (
           lead_id, kind, value_norm, value_raw, label, is_primary, is_generic, key_strong, flags
         )
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[])
         on conflict (lead_id, kind, value_norm) do update set
           label = coalesce(excluded.label, contact_point.label),
           is_primary = contact_point.is_primary or excluded.is_primary`,
        [leadId, kind, valueNorm, value.trim(), label ?? null, is_primary, isGeneric, keyStrong, flags],
      );

      const lead = await fetchLeadDetail(client, leadId);
      return { kind: "ok" as const, lead };
    });

    if (outcome.kind === "not_found") {
      return problems.notFound("Lead not found.");
    }
    if (outcome.kind === "conflict") {
      return problems.conflict(
        `This ${kind} already belongs to lead #${outcome.conflictLeadId}. You can merge the two leads.`,
        "contact_conflict",
        { conflict_lead_id: outcome.conflictLeadId },
      );
    }

    return jsonResponse(request, outcome.lead, { cacheClass: "N", status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to add contact.";
    return problems.unprocessable(message, "contact_add_failed");
  }
}
