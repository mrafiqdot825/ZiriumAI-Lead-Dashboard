import { z } from "zod";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const STATUS_KINDS = [
  "open",
  "closed_positive",
  "closed_negative",
  "closed_soft",
  "channel_blocked",
] as const;

const patchStatusSchema = z.object({
  label: z.string().trim().min(1).max(80).optional(),
  sort_order: z.number().int().optional(),
  kind: z.enum(STATUS_KINDS).optional(),
  color: z.string().trim().max(32).nullable().optional(),
});

interface StatusRow {
  id: number;
  code: string;
  label: string;
  sort_order: number;
  kind: (typeof STATUS_KINDS)[number];
  color: string | null;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return problems.badRequest("Invalid status id.");
  const statusId = Number(id);

  const parsed = await readJsonBody(request, patchStatusSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const updated = await withUserTx(auth.user.id, async (client) => {
      const existing = await client.query<StatusRow>(
        "select id, code, label, sort_order, kind, color from status where id = $1 for update",
        [statusId],
      );
      if (existing.rows.length === 0) return null;
      const cur = existing.rows[0];

      const res = await client.query<StatusRow>(
        `update status
         set label = $2, sort_order = $3, kind = $4, color = $5
         where id = $1
         returning id, code, label, sort_order, kind, color`,
        [
          statusId,
          parsed.data.label ?? cur.label,
          parsed.data.sort_order ?? cur.sort_order,
          parsed.data.kind ?? cur.kind,
          parsed.data.color !== undefined ? parsed.data.color : cur.color,
        ],
      );
      const r = res.rows[0];
      return {
        id: Number(r.id),
        code: r.code,
        label: r.label,
        sort_order: r.sort_order,
        kind: r.kind,
        color: r.color,
      };
    });

    if (!updated) return problems.notFound("Status not found.");
    return jsonResponse(request, { status: updated }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to update status.");
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return problems.badRequest("Invalid status id.");
  const statusId = Number(id);

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const exists = await client.query<{ id: number }>(
        "select id from status where id = $1 for update",
        [statusId],
      );
      if (exists.rows.length === 0) return { kind: "not_found" as const };

      const usage = await client.query<{ used: boolean }>(
        `select (
           exists(select 1 from lead where overall_status_id = $1)
           or exists(select 1 from lead_channel where status_id = $1)
           or exists(select 1 from status_alias where status_id = $1)
           or exists(select 1 from rule where status_after_send_id = $1)
         ) as used`,
        [statusId],
      );
      if (usage.rows[0]?.used) {
        return { kind: "in_use" as const };
      }

      await client.query("delete from status where id = $1", [statusId]);
      return { kind: "ok" as const };
    });

    if (outcome.kind === "not_found") {
      return problems.notFound("Status not found.");
    }
    if (outcome.kind === "in_use") {
      return problems.conflict(
        "Status is referenced by leads, channels, aliases, or rules and cannot be deleted.",
        "status_in_use",
      );
    }

    return jsonResponse(
      request,
      { id: statusId, deleted: true },
      { cacheClass: "N" },
    );
  } catch {
    return problems.internal("Failed to delete status.");
  }
}
