import { z } from "zod";
import { hashPassword } from "@/lib/auth/password";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const patchUserSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  role: z.enum(["admin", "manager", "marketing"]).optional(),
  active: z.boolean().optional(),
  password: z.string().min(8).max(128).optional(),
});

interface UserRow {
  id: string | number;
  email: string;
  name: string;
  role: "admin" | "manager" | "marketing";
  active: boolean;
  created_at: Date;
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
  if (!/^\d+$/.test(id)) {
    return problems.badRequest("Invalid user id.");
  }
  const targetId = Number(id);

  const parsed = await readJsonBody(request, patchUserSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const newPasswordHash = parsed.data.password
      ? await hashPassword(parsed.data.password)
      : null;

    const outcome = await withUserTx(auth.user.id, async (client) => {
      const existingRes = await client.query<UserRow>(
        `select id, email, name, role, active, created_at
         from app_user
         where id = $1
         for update`,
        [targetId],
      );
      if (existingRes.rows.length === 0) {
        return { kind: "not_found" as const };
      }

      const current = existingRes.rows[0];
      const nextRole = parsed.data.role ?? current.role;
      const nextActive = parsed.data.active ?? current.active;
      const nextName = parsed.data.name ?? current.name;

      // Guard: cannot deactivate or demote the last active admin
      const losesAdmin =
        current.role === "admin" &&
        current.active &&
        (nextRole !== "admin" || !nextActive);

      if (losesAdmin) {
        const adminCountRes = await client.query<{ cnt: number }>(
          `select count(*)::int as cnt
           from app_user
           where role = 'admin' and active = true and id <> $1`,
          [targetId],
        );
        if ((adminCountRes.rows[0]?.cnt ?? 0) === 0) {
          return { kind: "last_admin" as const };
        }
      }

      const updRes = await client.query<UserRow>(
        `update app_user
         set name = $2, role = $3, active = $4
         where id = $1
         returning id, email, name, role, active, created_at`,
        [targetId, nextName, nextRole, nextActive],
      );
      const updated = updRes.rows[0];

      if (newPasswordHash) {
        await client.query(
          `insert into user_credential (user_id, password_hash, updated_at)
           values ($1, $2, now())
           on conflict (user_id)
           do update set password_hash = excluded.password_hash, updated_at = now()`,
          [targetId, newPasswordHash],
        );
      }

      // Immediately revoke active sessions if user was deactivated
      if (current.active && !nextActive) {
        await client.query("delete from app_session where user_id = $1", [
          targetId,
        ]);
      }

      await client.query(
        `insert into activity_log (user_id, event_type, sentence)
         values ($1, 'user_updated', $2)`,
        [
          auth.user.id,
          `${auth.user.name} updated user ${updated.name} (role: ${updated.role}, active: ${updated.active}).`,
        ],
      );

      return {
        kind: "ok" as const,
        user: {
          id: Number(updated.id),
          email: updated.email,
          name: updated.name,
          role: updated.role,
          active: updated.active,
          created_at: updated.created_at.toISOString(),
        },
      };
    });

    if (outcome.kind === "not_found") {
      return problems.notFound("User not found.");
    }
    if (outcome.kind === "last_admin") {
      return problems.conflict(
        "Cannot deactivate or demote the last active admin.",
        "last_admin",
      );
    }

    return jsonResponse(request, { user: outcome.user }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to update user.");
  }
}
