import "server-only";
import { attachDatabasePool } from "@vercel/functions";
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";

declare global {
  var __leadDashboardPgPool: Pool | undefined;
}

const DEFAULT_READ_TIMEOUT_MS = 10_000;
const DEFAULT_WRITE_TIMEOUT_MS = 10_000;

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL environment variable is not set.");
  }

  const pool = new Pool({
    connectionString,
    max: 8,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    allowExitOnIdle: true,
  });

  attachDatabasePool(pool);
  return pool;
}

export function getPool(): Pool {
  if (!globalThis.__leadDashboardPgPool) {
    globalThis.__leadDashboardPgPool = createPool();
  }
  return globalThis.__leadDashboardPgPool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  values?: unknown[],
): Promise<QueryResult<T>> {
  return getPool().query<T>(text, values);
}

export async function withReadQuery<T>(
  fn: (client: PoolClient) => Promise<T>,
  options?: { timeoutMs?: number },
): Promise<T> {
  const timeoutMs = Math.max(100, Math.floor(options?.timeoutMs ?? DEFAULT_READ_TIMEOUT_MS));
  const client = await getPool().connect();
  try {
    await client.query("begin read only");
    await client.query("select set_config('statement_timeout', $1, true)", [String(timeoutMs)]);
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {
      // ignore rollback failure on broken connection
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function withUserTx<T>(
  userId: number | string,
  fn: (client: PoolClient) => Promise<T>,
  options?: { timeoutMs?: number },
): Promise<T> {
  const timeoutMs = Math.max(100, Math.floor(options?.timeoutMs ?? DEFAULT_WRITE_TIMEOUT_MS));
  const client = await getPool().connect();
  try {
    await client.query("begin");
    await client.query("select set_config('statement_timeout', $1, true)", [String(timeoutMs)]);
    await client.query("select set_config('app.user_id', $1, true)", [String(userId)]);
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {
      // ignore rollback failure on broken connection
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function withRollbackTx<T>(
  userId: number | string,
  fn: (client: PoolClient) => Promise<T>,
  options?: { timeoutMs?: number },
): Promise<T> {
  const timeoutMs = Math.max(100, Math.floor(options?.timeoutMs ?? DEFAULT_WRITE_TIMEOUT_MS));
  const client = await getPool().connect();
  try {
    await client.query("begin");
    await client.query("select set_config('statement_timeout', $1, true)", [String(timeoutMs)]);
    await client.query("select set_config('app.user_id', $1, true)", [String(userId)]);
    return await fn(client);
  } finally {
    try {
      await client.query("rollback");
    } catch {
      // ignore rollback failure on broken connection
    }
    client.release();
  }
}
