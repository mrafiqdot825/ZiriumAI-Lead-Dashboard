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

const createTemplateSchema = z.object({
  name: z.string().trim().min(1, "Template name is required.").max(120),
  channel: z.enum(CHANNELS),
  body: z.string().trim().min(1, "Template body is required.").max(10000),
  max_len: z.number().int().positive().nullable().optional(),
});

interface TemplateRow {
  id: string | number;
  name: string;
  channel: string;
  body: string;
  max_len: number | null;
  active: boolean;
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: ADMIN_ONLY_ROLES });
  if (!auth.ok) return auth.response;

  try {
    const items = await withReadQuery(async (client) => {
      const res = await client.query<TemplateRow>(
        `select id, name, channel, body, max_len, active
         from template
         order by active desc, channel asc, name asc`,
      );
      return res.rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        channel: r.channel,
        body: r.body,
        max_len: r.max_len,
        active: r.active,
      }));
    });

    return jsonResponse(request, { items }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to load templates.");
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, createTemplateSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const dup = await client.query<{ id: string | number }>(
        "select id from template where name = $1",
        [parsed.data.name],
      );
      if (dup.rows.length > 0) return { kind: "duplicate" as const };

      const res = await client.query<TemplateRow>(
        `insert into template (name, channel, body, max_len, active)
         values ($1, $2, $3, $4, true)
         returning id, name, channel, body, max_len, active`,
        [
          parsed.data.name,
          parsed.data.channel,
          parsed.data.body,
          parsed.data.max_len ?? null,
        ],
      );
      const r = res.rows[0];
      return {
        kind: "ok" as const,
        template: {
          id: Number(r.id),
          name: r.name,
          channel: r.channel,
          body: r.body,
          max_len: r.max_len,
          active: r.active,
        },
      };
    });

    if (outcome.kind === "duplicate") {
      return problems.conflict(
        "A template with this name already exists.",
        "template_exists",
      );
    }

    return jsonResponse(
      request,
      { template: outcome.template },
      { cacheClass: "N", status: 201 },
    );
  } catch {
    return problems.internal("Failed to create template.");
  }
}
