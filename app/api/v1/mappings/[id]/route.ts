import { connection } from "next/server";
import { z } from "zod";
import { WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const putMappingSchema = z.object({
  body: z.record(z.string(), z.unknown()),
  header_fingerprint: z.array(z.string().max(200)).max(200).default([]),
});

export async function PUT(
  request: Request,
  ctx: RouteContext<"/api/v1/mappings/[id]">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: WRITE_LEAD_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: mappingId } = await ctx.params;
  if (!/^[a-z0-9_]+\.[a-z0-9_]+$/.test(mappingId)) {
    return problems.badRequest(
      "mapping_id must match <group>.<name> using lowercase letters, digits, and underscores.",
      "invalid_mapping_id",
    );
  }

  const parsed = await readJsonBody(request, putMappingSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const saved = await withUserTx(auth.user.id, async (client) => {
      const res = await client.query<{
        mapping_id: string;
        version: number;
        body: Record<string, unknown>;
        header_fingerprint: string[];
        updated_at: Date;
      }>(
        `insert into mapping (mapping_id, version, body, header_fingerprint, updated_at)
         values ($1, 1, $2::jsonb, $3::text[], now())
         on conflict (mapping_id) do update set
           version = mapping.version + 1,
           body = excluded.body,
           header_fingerprint = excluded.header_fingerprint,
           updated_at = now()
         returning mapping_id, version, body, header_fingerprint, updated_at`,
        [mappingId, JSON.stringify(parsed.data.body), parsed.data.header_fingerprint],
      );
      const row = res.rows[0];
      return {
        mapping_id: row.mapping_id,
        version: row.version,
        body: row.body,
        header_fingerprint: row.header_fingerprint,
        updated_at: row.updated_at.toISOString(),
      };
    });

    return jsonResponse(request, { mapping: saved }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to save mapping.");
  }
}
