import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";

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
  if (!/^\d+$/.test(id)) return problems.badRequest("Invalid status alias id.");
  const aliasId = Number(id);

  try {
    const deleted = await withUserTx(auth.user.id, async (client) => {
      const res = await client.query<{ id: string | number }>(
        "delete from status_alias where id = $1 returning id",
        [aliasId],
      );
      return res.rows.length > 0;
    });

    if (!deleted) return problems.notFound("Status alias not found.");
    return jsonResponse(
      request,
      { id: aliasId, deleted: true },
      { cacheClass: "N" },
    );
  } catch {
    return problems.internal("Failed to delete status alias.");
  }
}
