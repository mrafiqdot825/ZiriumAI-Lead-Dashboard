import { connection } from "next/server";
import { query } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";

export async function GET(request: Request) {
  await connection();
  const startedAt = Date.now();
  try {
    await query("select 1 as ok");
    return jsonResponse(
      request,
      {
        ok: true,
        db: "up",
        latency_ms: Date.now() - startedAt,
      },
      { cacheClass: "N" },
    );
  } catch {
    return problems.serviceUnavailable("Database health check failed.", "db_unavailable");
  }
}
