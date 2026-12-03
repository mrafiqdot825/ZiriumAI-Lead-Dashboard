import "server-only";
import type { PoolClient } from "pg";

export function getIdempotencyKey(request: Request): string | null {
  const raw = request.headers.get("idempotency-key")?.trim();
  if (!raw || raw.length > 128) {
    return null;
  }
  return raw;
}

export interface IdempotentOutcome<T> {
  status: number;
  body: T;
  replayed: boolean;
}

export async function runWithIdempotency<T>(
  client: PoolClient,
  params: {
    userId: number;
    key: string | null;
    method: string;
    path: string;
  },
  execute: () => Promise<{ status: number; body: T }>,
): Promise<IdempotentOutcome<T>> {
  if (!params.key) {
    const fresh = await execute();
    return { ...fresh, replayed: false };
  }

  const existing = await client.query<{ status_code: number; response_body: T }>(
    `select status_code, response_body
     from idempotency_record
     where user_id = $1 and key = $2`,
    [params.userId, params.key],
  );

  if (existing.rows.length > 0) {
    const row = existing.rows[0];
    return {
      status: row.status_code,
      body: row.response_body,
      replayed: true,
    };
  }

  const fresh = await execute();
  await client.query(
    `insert into idempotency_record (user_id, key, method, path, status_code, response_body)
     values ($1, $2, $3, $4, $5, $6::jsonb)
     on conflict (user_id, key) do nothing`,
    [params.userId, params.key, params.method, params.path, fresh.status, JSON.stringify(fresh.body)],
  );

  return { ...fresh, replayed: false };
}
