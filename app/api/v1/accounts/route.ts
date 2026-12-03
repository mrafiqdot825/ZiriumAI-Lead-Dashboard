import { connection } from "next/server";
import { z } from "zod";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const PLATFORMS = [
  "linkedin",
  "email",
  "phone",
  "whatsapp",
  "instagram",
  "facebook",
  "other",
] as const;

const createAccountSchema = z.object({
  name: z.string().trim().min(1, "Account name is required.").max(120),
  platform: z.enum(PLATFORMS),
  owner_user_id: z.number().int().positive().nullable().optional(),
  daily_request_limit: z.number().int().positive().nullable().optional(),
  weekly_request_limit: z.number().int().positive().nullable().optional(),
});

interface AccountRow {
  id: string | number;
  name: string;
  platform: string;
  owner_user_id: string | number | null;
  daily_request_limit: number | null;
  weekly_request_limit: number | null;
  active: boolean;
  created_at: Date;
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: ADMIN_ONLY_ROLES });
  if (!auth.ok) return auth.response;

  try {
    const items = await withReadQuery(async (client) => {
      const accRes = await client.query<AccountRow>(
        `select id, name, platform, owner_user_id, daily_request_limit, weekly_request_limit, active, created_at
         from account
         order by active desc, platform asc, name asc`,
      );
      const memRes = await client.query<{
        account_id: string | number;
        user_id: string | number;
      }>("select account_id, user_id from account_member order by user_id");

      const membersByAcc = new Map<number, number[]>();
      for (const m of memRes.rows) {
        const aid = Number(m.account_id);
        const list = membersByAcc.get(aid) ?? [];
        list.push(Number(m.user_id));
        membersByAcc.set(aid, list);
      }

      return accRes.rows.map((r) => {
        const id = Number(r.id);
        return {
          id,
          name: r.name,
          platform: r.platform,
          owner_user_id:
            r.owner_user_id !== null ? Number(r.owner_user_id) : null,
          daily_request_limit: r.daily_request_limit,
          weekly_request_limit: r.weekly_request_limit,
          active: r.active,
          created_at: r.created_at.toISOString(),
          member_user_ids: membersByAcc.get(id) ?? [],
        };
      });
    });

    return jsonResponse(request, { items }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to load accounts.");
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, createAccountSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const dup = await client.query<{ id: string | number }>(
        "select id from account where platform = $1 and name = $2",
        [parsed.data.platform, parsed.data.name],
      );
      if (dup.rows.length > 0) return { kind: "duplicate" as const };

      const res = await client.query<AccountRow>(
        `insert into account (name, platform, owner_user_id, daily_request_limit, weekly_request_limit, active)
         values ($1, $2, $3, $4, $5, true)
         returning id, name, platform, owner_user_id, daily_request_limit, weekly_request_limit, active, created_at`,
        [
          parsed.data.name,
          parsed.data.platform,
          parsed.data.owner_user_id ?? null,
          parsed.data.daily_request_limit ?? null,
          parsed.data.weekly_request_limit ?? null,
        ],
      );
      const r = res.rows[0];
      return {
        kind: "ok" as const,
        account: {
          id: Number(r.id),
          name: r.name,
          platform: r.platform,
          owner_user_id:
            r.owner_user_id !== null ? Number(r.owner_user_id) : null,
          daily_request_limit: r.daily_request_limit,
          weekly_request_limit: r.weekly_request_limit,
          active: r.active,
          created_at: r.created_at.toISOString(),
          member_user_ids: [] as number[],
        },
      };
    });

    if (outcome.kind === "duplicate") {
      return problems.conflict(
        "An account with this name and platform already exists.",
        "account_exists",
      );
    }

    return jsonResponse(
      request,
      { account: outcome.account },
      { cacheClass: "N", status: 201 },
    );
  } catch {
    return problems.internal("Failed to create account.");
  }
}
