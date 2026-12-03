import { z } from "zod";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const FIELD_TYPES = ["text", "number", "date", "dropdown", "tag"] as const;

const patchFieldSchema = z.object({
  key: z.string().optional(),
  label: z.string().trim().min(1).max(100).optional(),
  type: z.enum(FIELD_TYPES).optional(),
  options: z.array(z.string().trim().min(1)).nullable().optional(),
});

interface FieldRow {
  id: string | number;
  key: string;
  label: string;
  type: (typeof FIELD_TYPES)[number];
  options: unknown;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return problems.badRequest("Invalid custom field id.");
  const fieldId = Number(id);

  const parsed = await readJsonBody(request, patchFieldSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const existing = await client.query<FieldRow>(
        "select id, key, label, type, options from custom_field_def where id = $1 for update",
        [fieldId],
      );
      if (existing.rows.length === 0) return { kind: "not_found" as const };
      const cur = existing.rows[0];

      if (parsed.data.key !== undefined && parsed.data.key !== cur.key) {
        return { kind: "immutable_key" as const };
      }

      const nextOptions =
        parsed.data.options !== undefined
          ? parsed.data.options === null
            ? null
            : JSON.stringify(parsed.data.options)
          : cur.options !== null
            ? JSON.stringify(cur.options)
            : null;

      const res = await client.query<FieldRow>(
        `update custom_field_def
         set label = $2, type = $3, options = $4::jsonb
         where id = $1
         returning id, key, label, type, options`,
        [
          fieldId,
          parsed.data.label ?? cur.label,
          parsed.data.type ?? cur.type,
          nextOptions,
        ],
      );
      const r = res.rows[0];
      return {
        kind: "ok" as const,
        field: {
          id: Number(r.id),
          key: r.key,
          label: r.label,
          type: r.type,
          options: r.options,
        },
      };
    });

    if (outcome.kind === "not_found") {
      return problems.notFound("Custom field not found.");
    }
    if (outcome.kind === "immutable_key") {
      return problems.badRequest(
        "Custom field key cannot be changed after creation.",
        "immutable_key",
      );
    }

    return jsonResponse(request, { field: outcome.field }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to update custom field.");
  }
}
