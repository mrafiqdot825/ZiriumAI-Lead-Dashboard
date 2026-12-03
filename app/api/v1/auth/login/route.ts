import { z } from "zod";
import { verifyPassword } from "@/lib/auth/password";
import { buildSessionCookieHeader, createSession } from "@/lib/auth/session";
import type { UserRole } from "@/lib/auth/types";
import { query } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const loginSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(256),
});

interface LoginUserRow {
  id: string | number;
  email: string;
  name: string;
  role: UserRole;
  active: boolean;
  password_hash: string;
}

export async function POST(request: Request) {
  const parsed = await readJsonBody(request, loginSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const normalizedEmail = parsed.data.email.toLowerCase();

  let rows: LoginUserRow[];
  try {
    const res = await query<LoginUserRow>(
      `select u.id, u.email, u.name, u.role, u.active, c.password_hash
       from app_user u
       join user_credential c on c.user_id = u.id
       where u.email = $1`,
      [normalizedEmail],
    );
    rows = res.rows;
  } catch {
    return problems.serviceUnavailable("Unable to reach authentication store.", "db_unavailable");
  }

  if (rows.length === 0 || !rows[0].active) {
    return problems.unauthorized("Invalid email or password.", "invalid_credentials");
  }

  const userRow = rows[0];
  const valid = await verifyPassword(parsed.data.password, userRow.password_hash);
  if (!valid) {
    return problems.unauthorized("Invalid email or password.", "invalid_credentials");
  }

  const userId = Number(userRow.id);
  const { token, expiresAt } = await createSession(userId);

  return jsonResponse(
    request,
    {
      user: {
        id: userId,
        email: userRow.email,
        name: userRow.name,
        role: userRow.role,
      },
    },
    {
      cacheClass: "N",
      headers: {
        "Set-Cookie": buildSessionCookieHeader(token, expiresAt),
      },
    },
  );
}
