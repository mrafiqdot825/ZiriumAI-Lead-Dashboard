import "server-only";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { query } from "@/lib/db/pool";
import { problems } from "@/lib/http/problem";
import { checkWriteRateLimit } from "@/lib/http/rate-limit";
import { authorizeUser } from "./rbac";
import { SESSION_COOKIE_NAME, type SessionUser, type UserRole } from "./types";

const DEFAULT_SESSION_TTL_HOURS = 12;
const SLIDING_REFRESH_THRESHOLD_MS = 5 * 60 * 1000;

export function getSessionTtlMs(): number {
  const raw = Number(process.env.SESSION_TTL_HOURS ?? DEFAULT_SESSION_TTL_HOURS);
  const hours = Number.isFinite(raw) && raw > 0 && raw <= 720 ? raw : DEFAULT_SESSION_TTL_HOURS;
  return hours * 60 * 60 * 1000;
}

export function buildSessionCookieHeader(token: string, expiresAt: Date): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Expires=${expiresAt.toUTCString()}`,
    `Max-Age=${Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000))}`,
  ];
  if (process.env.NODE_ENV === "production") {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildClearSessionCookieHeader(): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  ];
  if (process.env.NODE_ENV === "production") {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function extractSessionTokenFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) {
    return null;
  }
  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex === -1) continue;
    const name = part.slice(0, eqIndex).trim();
    if (name === SESSION_COOKIE_NAME) {
      const value = part.slice(eqIndex + 1).trim();
      return value ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

export async function createSession(userId: number): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + getSessionTtlMs());

  await query(
    `insert into app_session (id, user_id, expires_at, last_seen_at)
     values ($1, $2, $3, now())`,
    [token, userId, expiresAt.toISOString()],
  );

  return { token, expiresAt };
}

export async function deleteSession(token: string): Promise<void> {
  await query("delete from app_session where id = $1", [token]);
}

interface SessionRow {
  user_id: string | number;
  email: string;
  name: string;
  role: UserRole;
  last_seen_at: Date;
}

export async function getSessionUserFromToken(token: string | null): Promise<SessionUser | null> {
  if (!token || token.length < 32) {
    return null;
  }

  const res = await query<SessionRow>(
    `select u.id as user_id, u.email, u.name, u.role, s.last_seen_at
     from app_session s
     join app_user u on u.id = s.user_id
     where s.id = $1
       and s.expires_at > now()
       and u.active = true`,
    [token],
  );

  if (res.rows.length === 0) {
    return null;
  }

  const row = res.rows[0];
  const lastSeenMs = new Date(row.last_seen_at).getTime();
  if (Date.now() - lastSeenMs > SLIDING_REFRESH_THRESHOLD_MS) {
    const newExpiry = new Date(Date.now() + getSessionTtlMs());
    await query(
      `update app_session
       set last_seen_at = now(), expires_at = $2
       where id = $1`,
      [token, newExpiry.toISOString()],
    );
  }

  return {
    id: Number(row.user_id),
    email: row.email,
    name: row.name,
    role: row.role,
  };
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value ?? null;
  return getSessionUserFromToken(token);
}

export type AuthCheckResult =
  | { ok: true; user: SessionUser; token: string }
  | { ok: false; response: Response };

export async function requireAuth(
  request: Request,
  options?: { roles?: readonly UserRole[]; isWrite?: boolean },
): Promise<AuthCheckResult> {
  const token = extractSessionTokenFromRequest(request);
  const user = await getSessionUserFromToken(token);
  const authz = authorizeUser(user, options?.roles);

  if (!authz.ok) {
    return {
      ok: false,
      response: authz.status === 401 ? problems.unauthorized() : problems.forbidden(),
    };
  }

  if (options?.isWrite) {
    const rate = checkWriteRateLimit(authz.user.id);
    if (!rate.allowed) {
      return {
        ok: false,
        response: problems.tooManyRequests(rate.retryAfterSeconds),
      };
    }
  }

  return { ok: true, user: authz.user, token: token as string };
}
