import { z } from "zod";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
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

const patchAccountSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  platform: z.enum(PLATFORMS).optional(),
  owner_user_id: z.number().int().positive().nullable().optional(),
  daily_request_limit: z.number().int().positive().nullable().optional(),
  weekly_request_limit: z.number().int().positive().nullable().optional(),
  active: z.boolean().optional(),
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
  if (!/^\d+$/.test(id)) {
    return problems.badRequest("Invalid account id.");
  }
  const accountId = Number(id);

  const parsed = await readJsonBody(request, patchAccountSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const existingRes = await client.query<AccountRow>(
        `select id, name, platform, owner_user_id, daily_request_limit, weekly_request_limit, active, created_at
         from account
         where id = $1
         for update`,
        [accountId],
      );
      if (existingRes.rows.length === 0) return { kind: "not_found" as const };

      const current = existingRes.rows[0];
      const nextPlatform = parsed.data.platform ?? current.platform;

      if (nextPlatform !== current.platform) {
        const usageRes = await client.query<{ used: boolean }>(
          `select (
             exists(select 1 from lead where account_id = $1)
             or exists(select 1 from lead_channel where account_id = $1)
             or exists(select 1 from interaction where account_id = $1)
             or exists(select 1 from draft where account_id = $1)
           ) as used`,
          [accountId],
        );
        if (usageRes.rows[0]?.used) {
          return { kind: "platform_in_use" as const };
        }
      }

      const nextName = parsed.data.name ?? current.name;
      const nextOwner =
        parsed.data.owner_user_id !== undefined
          ? parsed.data.owner_user_id
          : current.owner_user_id !== null
            ? Number(current.owner_user_id)
            : null;
      const nextDaily =
        parsed.data.daily_request_limit !== undefined
          ? parsed.data.daily_request_limit
          : current.daily_request_limit;
      const nextWeekly =
        parsed.data.weekly_request_limit !== undefined
          ? parsed.data.weekly_request_limit
          : current.weekly_request_limit;
      const nextActive = parsed.data.active ?? current.active;

      const updRes = await client.query<AccountRow>(
        `update account
         set name = $2,
             platform = $3,
             owner_user_id = $4,
             daily_request_limit = $5,
             weekly_request_limit = $6,
             active = $7
         where id = $1
         returning id, name, platform, owner_user_id, daily_request_limit, weekly_request_limit, active, created_at`,
        [
          accountId,
          nextName,
          nextPlatform,
          nextOwner,
          nextDaily,
          nextWeekly,
          nextActive,
        ],
      );
      const r = updRes.rows[0];

      const memRes = await client.query<{ user_id: string | number }>(
        "select user_id from account_member where account_id = $1 order by user_id",
        [accountId],
      );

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
          member_user_ids: memRes.rows.map((m) => Number(m.user_id)),
        },
      };
    });

    if (outcome.kind === "not_found") {
      return problems.notFound("Account not found.");
    }
    if (outcome.kind === "platform_in_use") {
      return problems.conflict(
        "Platform cannot be changed once leads, channels, interactions, or drafts use this account.",
        "platform_in_use",
      );
    }

    return jsonResponse(
      request,
      { account: outcome.account },
      { cacheClass: "N" },
    );
  } catch {
    return problems.internal("Failed to update account.");
  }
}
