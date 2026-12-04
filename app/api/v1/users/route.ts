import { connection } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/lib/auth/password";
import { ADMIN_ONLY_ROLES, WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const createUserSchema = z.object({
  email: z.string().trim().toLowerCase().email("Valid email is required."),
  name: z.string().trim().min(1, "Name is required.").max(120),
  role: z.enum(["admin", "manager", "marketing"]),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128),
});

interface UserRow {
  id: string | number;
  email: string;
  name: string;
  role: "admin" | "manager" | "marketing";
  active: boolean;
  created_at: Date;
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES });
  if (!auth.ok) return auth.response;

  try {
    const items = await withReadQuery(async (client) => {
      const res = await client.query<UserRow>(
        `select id, email, name, role, active, created_at
         from app_user
         order by active desc, name asc`,
      );
      return res.rows.map((r) => ({
        id: Number(r.id),
        email: r.email,
        name: r.name,
        role: r.role,
        active: r.active,
        created_at: r.created_at.toISOString(),
      }));
    });

    return jsonResponse(request, { items }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to load users.");
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, createUserSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const passwordHash = await hashPassword(parsed.data.password);

    const outcome = await withUserTx(auth.user.id, async (client) => {
      const existing = await client.query<{ id: string | number }>(
        "select id from app_user where email = $1",
        [parsed.data.email],
      );
      if (existing.rows.length > 0) {
        return { kind: "duplicate" as const };
      }

      const inserted = await client.query<UserRow>(
        `insert into app_user (email, name, role, active)
         values ($1, $2, $3, true)
         returning id, email, name, role, active, created_at`,
        [parsed.data.email, parsed.data.name, parsed.data.role],
      );
      const user = inserted.rows[0];

      await client.query(
        `insert into user_credential (user_id, password_hash)
         values ($1, $2)`,
        [user.id, passwordHash],
      );

      await client.query(
        `insert into activity_log (user_id, event_type, sentence)
         values ($1, 'user_created', $2)`,
        [
          auth.user.id,
          `${auth.user.name} created user ${user.name} (${user.role}).`,
        ],
      );

      return {
        kind: "ok" as const,
        user: {
          id: Number(user.id),
          email: user.email,
          name: user.name,
          role: user.role,
          active: user.active,
          created_at: user.created_at.toISOString(),
        },
      };
    });

    if (outcome.kind === "duplicate") {
      return problems.conflict(
        "A user with this email already exists.",
        "email_exists",
      );
    }

    return jsonResponse(
      request,
      { user: outcome.user },
      { cacheClass: "N", status: 201 },
    );
  } catch {
    return problems.internal("Failed to create user.");
  }
}
