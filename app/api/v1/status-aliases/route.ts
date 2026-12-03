import { connection } from "next/server";
import { z } from "zod";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const CHANNELS = [
  "linkedin",
  "email",
  "phone",
  "whatsapp",
  "instagram",
  "facebook",
  "other",
] as const;

const createAliasSchema = z.object({
  alias_norm: z.string().trim().toLowerCase().min(1).max(120),
  channel: z.enum(CHANNELS).nullable().optional(),
  status_id: z.number().int().positive(),
  confidence: z.enum(["high", "medium", "low"]).optional().default("high"),
});

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: ADMIN_ONLY_ROLES });
  if (!auth.ok) return auth.response;

  try {
    const items = await withReadQuery(async (client) => {
      const res = await client.query<{
        id: string | number;
        alias_norm: string;
        channel: string | null;
        status_id: number;
        status_label: string;
        confidence: "high" | "medium" | "low";
      }>(
        `select a.id, a.alias_norm, a.channel, a.status_id, s.label as status_label, a.confidence
         from status_alias a
         join status s on s.id = a.status_id
         order by a.alias_norm asc, coalesce(a.channel, '*') asc`,
      );
      return res.rows.map((r) => ({
        id: Number(r.id),
        alias_norm: r.alias_norm,
        channel: r.channel,
        status_id: Number(r.status_id),
        status_label: r.status_label,
        confidence: r.confidence,
      }));
    });

    return jsonResponse(request, { items }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to load status aliases.");
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, createAliasSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const ch = parsed.data.channel ?? null;
      const dup = await client.query<{ id: string | number }>(
        "select id from status_alias where alias_norm = $1 and coalesce(channel, '*') = coalesce($2, '*')",
        [parsed.data.alias_norm, ch],
      );
      if (dup.rows.length > 0) return { kind: "duplicate" as const };

      const inserted = await client.query<{
        id: string | number;
        alias_norm: string;
        channel: string | null;
        status_id: number;
        confidence: "high" | "medium" | "low";
      }>(
        `insert into status_alias (alias_norm, channel, status_id, confidence)
         values ($1, $2, $3, $4)
         returning id, alias_norm, channel, status_id, confidence`,
        [parsed.data.alias_norm, ch, parsed.data.status_id, parsed.data.confidence],
      );
      const r = inserted.rows[0];
      const st = await client.query<{ label: string }>(
        "select label from status where id = $1",
        [r.status_id],
      );
      return {
        kind: "ok" as const,
        alias: {
          id: Number(r.id),
          alias_norm: r.alias_norm,
          channel: r.channel,
          status_id: Number(r.status_id),
          status_label: st.rows[0]?.label ?? "",
          confidence: r.confidence,
        },
      };
    });

    if (outcome.kind === "duplicate") {
      return problems.conflict(
        "This status alias already exists for the selected channel.",
        "alias_exists",
      );
    }

    return jsonResponse(
      request,
      { alias: outcome.alias },
      { cacheClass: "N", status: 201 },
    );
  } catch {
    return problems.internal("Failed to create status alias.");
  }
}
