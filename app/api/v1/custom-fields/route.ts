import { connection } from "next/server";
import { z } from "zod";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const FIELD_TYPES = ["text", "number", "date", "dropdown", "tag"] as const;

const createFieldSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]*$/, "Key must be lowercase snake_case."),
  label: z.string().trim().min(1, "Label is required.").max(100),
  type: z.enum(FIELD_TYPES),
  options: z.array(z.string().trim().min(1)).nullable().optional(),
});

interface FieldRow {
  id: string | number;
  key: string;
  label: string;
  type: (typeof FIELD_TYPES)[number];
  options: unknown;
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: ADMIN_ONLY_ROLES });
  if (!auth.ok) return auth.response;

  try {
    const items = await withReadQuery(async (client) => {
      const res = await client.query<FieldRow>(
        "select id, key, label, type, options from custom_field_def order by id asc",
      );
      return res.rows.map((r) => ({
        id: Number(r.id),
        key: r.key,
        label: r.label,
        type: r.type,
        options: r.options,
      }));
    });

    return jsonResponse(request, { items }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to load custom fields.");
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, createFieldSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const dup = await client.query<{ id: string | number }>(
        "select id from custom_field_def where key = $1",
        [parsed.data.key],
      );
      if (dup.rows.length > 0) return { kind: "duplicate" as const };

      const res = await client.query<FieldRow>(
        `insert into custom_field_def (key, label, type, options)
         values ($1, $2, $3, $4::jsonb)
         returning id, key, label, type, options`,
        [
          parsed.data.key,
          parsed.data.label,
          parsed.data.type,
          parsed.data.options ? JSON.stringify(parsed.data.options) : null,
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

    if (outcome.kind === "duplicate") {
      return problems.conflict(
        "A custom field with this key already exists.",
        "field_exists",
      );
    }

    return jsonResponse(
      request,
      { field: outcome.field },
      { cacheClass: "N", status: 201 },
    );
  } catch {
    return problems.internal("Failed to create custom field.");
  }
}
