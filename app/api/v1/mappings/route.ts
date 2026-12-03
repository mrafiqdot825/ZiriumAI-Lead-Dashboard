import { connection } from "next/server";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";
import { listAllMappings } from "@/lib/imports/mappings-loader";

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  try {
    const items = await withReadQuery((client) => listAllMappings(client));
    return jsonResponse(request, { items }, { cacheClass: "L" });
  } catch {
    return problems.internal("Failed to load saved mappings.");
  }
}
