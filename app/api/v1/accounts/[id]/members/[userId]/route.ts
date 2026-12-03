import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string; userId: string }> },
) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const { id, userId } = await context.params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(userId)) {
    return problems.badRequest("Invalid account or user id.");
  }

  try {
    await withUserTx(auth.user.id, async (client) => {
      await client.query(
        `insert into account_member (account_id, user_id)
         values ($1, $2)
         on conflict do nothing`,
        [Number(id), Number(userId)],
      );
    });

    return jsonResponse(
      request,
      { account_id: Number(id), user_id: Number(userId), assigned: true },
      { cacheClass: "N" },
    );
  } catch {
    return problems.internal("Failed to add account member.");
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; userId: string }> },
) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const { id, userId } = await context.params;
  if (!/^\d+$/.test(id) || !/^\d+$/.test(userId)) {
    return problems.badRequest("Invalid account or user id.");
  }

  try {
    await withUserTx(auth.user.id, async (client) => {
      await client.query(
        "delete from account_member where account_id = $1 and user_id = $2",
        [Number(id), Number(userId)],
      );
    });

    return jsonResponse(
      request,
      { account_id: Number(id), user_id: Number(userId), assigned: false },
      { cacheClass: "N" },
    );
  } catch {
    return problems.internal("Failed to remove account member.");
  }
}
