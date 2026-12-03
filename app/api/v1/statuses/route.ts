import { connection } from "next/server";
import { z } from "zod";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const STATUS_KINDS = [
  "open",
  "closed_positive",
  "closed_negative",
  "closed_soft",
  "channel_blocked",
] as const;

const createStatusSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]*$/, "Code must be lowercase snake_case."),
  label: z.string().trim().min(1, "Label is required.").max(80),
  sort_order: z.number().int(),
  kind: z.enum(STATUS_KINDS),
  color: z.string().trim().max(32).nullable().optional(),
});

interface StatusRow {
  id: number;
  code: string;
  label: string;
  sort_order: number;
  kind: (typeof STATUS_KINDS)[number];
  color: string | null;
  usage_count?: number;
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: ADMIN_ONLY_ROLES });
  if (!auth.ok) return auth.response;

  try {
    const items = await withReadQuery(async (client) => {
      const res = await client.query<StatusRow>(
        `select
           s.id, s.code, s.label, s.sort_order, s.kind, s.color,
           (
             (select count(*)::int from lead_channel lc where lc.status_id = s.id)
             + (select count(*)::int from lead l where l.overall_status_id = s.id and l.deleted_at is null)
           )::int as usage_count
         from status s
         order by s.sort_order asc, s.id asc`,
      );
      return res.rows.map((r) => ({
        id: Number(r.id),
        code: r.code,
        label: r.label,
        sort_order: r.sort_order,
        kind: r.kind,
        color: r.color,
        usage_count: r.usage_count ?? 0,
      }));
    });

    return jsonResponse(request, { items }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to load statuses.");
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, createStatusSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const dup = await client.query<{ id: number }>(
        "select id from status where code = $1",
        [parsed.data.code],
      );
      if (dup.rows.length > 0) return { kind: "duplicate" as const };

      const res = await client.query<StatusRow>(
        `insert into status (code, label, sort_order, kind, color)
         values ($1, $2, $3, $4, $5)
         returning id, code, label, sort_order, kind, color`,
        [
          parsed.data.code,
          parsed.data.label,
          parsed.data.sort_order,
          parsed.data.kind,
          parsed.data.color ?? null,
        ],
      );
      const r = res.rows[0];
      return {
        kind: "ok" as const,
        status: {
          id: Number(r.id),
          code: r.code,
          label: r.label,
          sort_order: r.sort_order,
          kind: r.kind,
          color: r.color,
          usage_count: 0,
        },
      };
    });

    if (outcome.kind === "duplicate") {
      return problems.conflict(
        "A status with this code already exists.",
        "status_exists",
      );
    }

    return jsonResponse(
      request,
      { status: outcome.status },
      { cacheClass: "N", status: 201 },
    );
  } catch {
    return problems.internal("Failed to create status.");
  }
}
