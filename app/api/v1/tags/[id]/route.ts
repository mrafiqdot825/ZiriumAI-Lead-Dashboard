import { z } from "zod";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const patchTagSchema = z.object({
  name: z.string().trim().min(1, "Tag name is required.").max(64),
});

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
  if (!/^\d+$/.test(id)) return problems.badRequest("Invalid tag id.");
  const tagId = Number(id);

  const parsed = await readJsonBody(request, patchTagSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const dup = await client.query<{ id: string | number }>(
        "select id from tag where lower(name) = lower($1) and id <> $2",
        [parsed.data.name, tagId],
      );
      if (dup.rows.length > 0) return { kind: "duplicate" as const };

      const res = await client.query<{ id: string | number; name: string }>(
        "update tag set name = $2 where id = $1 returning id, name",
        [tagId, parsed.data.name],
      );
      if (res.rows.length === 0) return { kind: "not_found" as const };
      return {
        kind: "ok" as const,
        tag: { id: Number(res.rows[0].id), name: res.rows[0].name },
      };
    });

    if (outcome.kind === "not_found") return problems.notFound("Tag not found.");
    if (outcome.kind === "duplicate") {
      return problems.conflict("A tag with this name already exists.", "tag_exists");
    }

    return jsonResponse(request, { tag: outcome.tag }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to rename tag.");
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
  if (!/^\d+$/.test(id)) return problems.badRequest("Invalid tag id.");
  const tagId = Number(id);

  try {
    const deleted = await withUserTx(auth.user.id, async (client) => {
      const res = await client.query<{ id: string | number }>(
        "delete from tag where id = $1 returning id",
        [tagId],
      );
      return res.rows.length > 0;
    });

    if (!deleted) return problems.notFound("Tag not found.");
    return jsonResponse(
      request,
      { id: tagId, deleted: true },
      { cacheClass: "N" },
    );
  } catch {
    return problems.internal("Failed to delete tag.");
  }
}
