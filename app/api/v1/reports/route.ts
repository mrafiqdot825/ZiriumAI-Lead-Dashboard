import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { parseQuery, problems } from "@/lib/http/problem";
import { fetchReports } from "@/lib/reports/query";

const reportsQuerySchema = z.object({
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  granularity: z.enum(["daily", "weekly"]).optional().default("weekly"),
});

function defaultDateRange(): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const fromDate = new Date(now);
  fromDate.setUTCDate(fromDate.getUTCDate() - 30);
  return { from: fromDate.toISOString().slice(0, 10), to };
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const parsed = parseQuery(request, reportsQuerySchema);
  if (!parsed.ok) return parsed.response;

  const defaults = defaultDateRange();
  const from = parsed.data.from ?? defaults.from;
  const to = parsed.data.to ?? defaults.to;
  if (from > to) {
    return problems.badRequest("from date must be on or before to date.");
  }

  try {
    const data = await withReadQuery((client) =>
      fetchReports(client, {
        from,
        to,
        granularity: parsed.data.granularity,
      }),
    );

    return jsonResponse(request, data, { cacheClass: "S" });
  } catch {
    return problems.internal("Failed to compute reports.");
  }
}
