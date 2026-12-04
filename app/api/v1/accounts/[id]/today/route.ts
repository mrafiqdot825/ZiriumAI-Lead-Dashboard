import { connection } from "next/server";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import type { AccountTodayResponse } from "@/lib/api/types";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";

function getAppTimezone(): string {
  const tz = process.env.APP_TIMEZONE?.trim() || "Asia/Karachi";
  return /^[A-Za-z0-9_/+:-]+$/.test(tz) ? tz : "Asia/Karachi";
}

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/v1/accounts/[id]/today">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) {
    return auth.response;
  }

  const { id: rawId } = await ctx.params;
  if (!/^\d+$/.test(rawId)) {
    return problems.badRequest("Account id must be a positive integer.", "invalid_id");
  }
  const accountId = Number(rawId);
  if (!Number.isSafeInteger(accountId) || accountId <= 0) {
    return problems.badRequest("Account id must be a positive integer.", "invalid_id");
  }

  const timezone = getAppTimezone();

  try {
    const result = await withReadQuery<AccountTodayResponse | null>(async (client) => {
      const accountRes = await client.query<{
        id: string | number;
        name: string;
        platform: string;
        daily_request_limit: number | null;
        weekly_request_limit: number | null;
      }>(
        `select id, name, platform, daily_request_limit, weekly_request_limit
         from account
         where id = $1`,
        [accountId],
      );

      if (accountRes.rows.length === 0) {
        return null;
      }

      const acc = accountRes.rows[0];
      const usageRes = await client.query<{ daily_used: number; weekly_used: number }>(
        `select
           (select count(*)::int from (
              select i.lead_id
              from interaction i
              where i.account_id = $1
                and i.direction = 'out'
                and (i.happened_at at time zone $2)::date = (now() at time zone $2)::date
              union
              select l.id as lead_id
              from lead l
              where l.account_id = $1
                and l.deleted_at is null
                and (
                  (l.created_at at time zone $2)::date = (now() at time zone $2)::date
                  or exists (
                    select 1 from lead_channel lc
                    where lc.lead_id = l.id
                      and lc.account_id = $1
                      and lc.date_contacted = (now() at time zone $2)::date
                  )
                )
            ) d_used) as daily_used,
           (select count(*)::int from (
              select i.lead_id
              from interaction i
              where i.account_id = $1
                and i.direction = 'out'
                and (i.happened_at at time zone $2)::date >= date_trunc('week', (now() at time zone $2))::date
              union
              select l.id as lead_id
              from lead l
              where l.account_id = $1
                and l.deleted_at is null
                and (
                  (l.created_at at time zone $2)::date >= date_trunc('week', (now() at time zone $2))::date
                  or exists (
                    select 1 from lead_channel lc
                    where lc.lead_id = l.id
                      and lc.account_id = $1
                      and lc.date_contacted >= date_trunc('week', (now() at time zone $2))::date
                  )
                )
            ) w_used) as weekly_used`,
        [accountId, timezone],
      );

      const dailyUsed = usageRes.rows[0]?.daily_used ?? 0;
      const weeklyUsed = usageRes.rows[0]?.weekly_used ?? 0;
      const dailyLimit = acc.daily_request_limit;
      const weeklyLimit = acc.weekly_request_limit;

      const dailyRemaining = dailyLimit !== null ? Math.max(0, dailyLimit - dailyUsed) : null;
      const weeklyRemaining = weeklyLimit !== null ? Math.max(0, weeklyLimit - weeklyUsed) : null;
      const limitReached =
        (dailyLimit !== null && dailyUsed >= dailyLimit) ||
        (weeklyLimit !== null && weeklyUsed >= weeklyLimit);

      return {
        account_id: Number(acc.id),
        name: acc.name,
        platform: acc.platform,
        timezone,
        daily_used: dailyUsed,
        daily_limit: dailyLimit,
        daily_remaining: dailyRemaining,
        weekly_used: weeklyUsed,
        weekly_limit: weeklyLimit,
        weekly_remaining: weeklyRemaining,
        limit_reached: limitReached,
      };
    });

    if (!result) {
      return problems.notFound("Account not found.");
    }

    return jsonResponse(request, result, { cacheClass: "S" });
  } catch {
    return problems.internal("Failed to load account daily activity.");
  }
}
