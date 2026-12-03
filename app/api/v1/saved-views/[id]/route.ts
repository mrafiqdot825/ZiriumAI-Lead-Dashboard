import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const patchSavedViewSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    filter: z.record(z.string(), z.unknown()).optional(),
    shared: z.boolean().optional(),
  })
  .refine(
    (d) => d.name !== undefined || d.filter !== undefined || d.shared !== undefined,
    "Provide at least one field to update.",
  );

function parseId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/v1/saved-views/[id]">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES, isWrite: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { id: rawId } = await ctx.params;
  const viewId = parseId(rawId);
  if (!viewId) {
    return problems.badRequest("Invalid saved view id.", "invalid_id");
  }

  const parsed = await readJsonBody(request, patchSavedViewSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const existing = await client.query<{
        id: string | number;
        owner_id: string | number;
        name: string;
        filter: Record<string, unknown>;
        shared: boolean;
      }>(`select id, owner_id, name, filter, shared from saved_view where id = $1`, [viewId]);

      if (existing.rows.length === 0) {
        return { kind: "not_found" as const };
      }

      const row = existing.rows[0];
      const isOwner = Number(row.owner_id) === auth.user.id;
      if (!isOwner && auth.user.role !== "admin") {
        return { kind: "forbidden" as const };
      }

      const nextName = parsed.data.name ?? row.name;
      const nextFilter = parsed.data.filter ?? row.filter;
      const nextShared = parsed.data.shared ?? row.shared;

      const updated = await client.query<{
        id: string | number;
        owner_id: string | number;
        name: string;
        filter: Record<string, unknown>;
        shared: boolean;
      }>(
        `update saved_view
         set name = $1, filter = $2::jsonb, shared = $3
         where id = $4
         returning id, owner_id, name, filter, shared`,
        [nextName, JSON.stringify(nextFilter), nextShared, viewId],
      );

      const u = updated.rows[0];
      return {
        kind: "ok" as const,
        view: {
          id: Number(u.id),
          owner_id: Number(u.owner_id),
          name: u.name,
          filter: u.filter,
          shared: u.shared,
        },
      };
    });

    if (outcome.kind === "not_found") return problems.notFound("Saved view not found.");
    if (outcome.kind === "forbidden") return problems.forbidden("You can only edit your own saved views.");
    return jsonResponse(request, { view: outcome.view }, { cacheClass: "N" });
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "23505") {
      return problems.conflict("A saved view with that name already exists.", "duplicate_view");
    }
    return problems.internal("Failed to update saved view.");
  }
}

export async function DELETE(
  request: Request,
  ctx: RouteContext<"/api/v1/saved-views/[id]">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES, isWrite: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { id: rawId } = await ctx.params;
  const viewId = parseId(rawId);
  if (!viewId) {
    return problems.badRequest("Invalid saved view id.", "invalid_id");
  }

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const existing = await client.query<{ owner_id: string | number }>(
        `select owner_id from saved_view where id = $1`,
        [viewId],
      );
      if (existing.rows.length === 0) {
        return "not_found" as const;
      }
      const isOwner = Number(existing.rows[0].owner_id) === auth.user.id;
      if (!isOwner && auth.user.role !== "admin") {
        return "forbidden" as const;
      }
      await client.query(`delete from saved_view where id = $1`, [viewId]);
      return "ok" as const;
    });

    if (outcome === "not_found") return problems.notFound("Saved view not found.");
    if (outcome === "forbidden") return problems.forbidden("You can only delete your own saved views.");
    return jsonResponse(request, { ok: true }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to delete saved view.");
  }
}
