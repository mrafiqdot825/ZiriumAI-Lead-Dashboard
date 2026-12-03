import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const createSavedViewSchema = z.object({
  name: z.string().trim().min(1).max(80),
  filter: z.record(z.string(), z.unknown()),
  shared: z.boolean().optional().default(false),
});

export async function POST(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES, isWrite: true });
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = await readJsonBody(request, createSavedViewSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const { name, filter, shared } = parsed.data;
  const canShare = auth.user.role === "admin" || auth.user.role === "manager";
  const effectiveShared = shared && canShare;

  try {
    const view = await withUserTx(auth.user.id, async (client) => {
      const res = await client.query<{
        id: string | number;
        owner_id: string | number;
        name: string;
        filter: Record<string, unknown>;
        shared: boolean;
      }>(
        `insert into saved_view (owner_id, name, filter, shared)
         values ($1, $2, $3::jsonb, $4)
         returning id, owner_id, name, filter, shared`,
        [auth.user.id, name, JSON.stringify(filter), effectiveShared],
      );
      const row = res.rows[0];
      return {
        id: Number(row.id),
        owner_id: Number(row.owner_id),
        name: row.name,
        filter: row.filter,
        shared: row.shared,
      };
    });

    return jsonResponse(request, { view }, { cacheClass: "N", status: 201 });
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === "23505") {
      return problems.conflict("A saved view with that name already exists.", "duplicate_view");
    }
    return problems.internal("Failed to create saved view.");
  }
}
