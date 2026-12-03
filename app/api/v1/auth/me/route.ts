import { connection } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { jsonResponse } from "@/lib/http/cache";

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request);
  if (!auth.ok) {
    return auth.response;
  }

  return jsonResponse(request, { user: auth.user }, { cacheClass: "N" });
}
