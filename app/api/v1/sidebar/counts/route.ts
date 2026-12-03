import { connection } from "next/server";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import type { SidebarCountsResponse } from "@/lib/api/types";
import { withReadQuery } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems } from "@/lib/http/problem";

function getAppTimezone(): string {
  const tz = process.env.APP_TIMEZONE?.trim() || "Asia/Karachi";
  return /^[A-Za-z0-9_/+:-]+$/.test(tz) ? tz : "Asia/Karachi";
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) {
    return auth.response;
  }

  const timezone = getAppTimezone();

  try {
    const data = await withReadQuery<SidebarCountsResponse>(async (client) => {
      const [
        leadTotalsRes,
        byAccountRes,
        byStatusRes,
        byListRes,
        draftsDueRes,
        followUpsDueRes,
        openDuplicatesRes,
        unreadChatRes,
        accountsCountRes,
        pendingStagedRes,
      ] = await Promise.all([
        client.query<{ total_leads: number; needs_review_leads: number }>(
          `select
             count(*)::int as total_leads,
             count(*) filter (where needs_review)::int as needs_review_leads
           from lead
           where deleted_at is null`,
        ),
        client.query<{ account_id: string | number; cnt: number }>(
          `select account_id, count(*)::int as cnt
           from lead
           where deleted_at is null and account_id is not null
           group by account_id`,
        ),
        client.query<{ overall_status_id: number; cnt: number }>(
          `select overall_status_id, count(*)::int as cnt
           from lead
           where deleted_at is null and overall_status_id is not null
           group by overall_status_id`,
        ),
        client.query<{ source_list_id: string | number; cnt: number }>(
          `select ls.source_list_id, count(distinct ls.lead_id)::int as cnt
           from lead_source ls
           join lead l on l.id = ls.lead_id
           where l.deleted_at is null
           group by ls.source_list_id`,
        ),
        client.query<{ cnt: number }>(
          `select count(*)::int as cnt
           from draft
           where state in ('draft', 'ready')
             and due_on <= (now() at time zone $1)::date`,
          [timezone],
        ),
        client.query<{ cnt: number }>(
          `select count(*)::int as cnt
           from follow_up
           where state = 'open'
             and due_on <= (now() at time zone $1)::date`,
          [timezone],
        ),
        client.query<{ cnt: number }>(
          `select count(*)::int as cnt
           from duplicate_candidate
           where state = 'open'`,
        ),
        client.query<{ cnt: number }>(
          `select count(*)::int as cnt
           from chat_message m
           left join chat_read_state r
             on r.channel_id = m.channel_id and r.user_id = $1
           where m.deleted_at is null
             and m.id > coalesce(r.last_read_msg, 0)`,
          [auth.user.id],
        ),
        auth.user.role === "marketing"
          ? client.query<{ accounts_count: number; linkedin_accounts_count: number }>(
              `select
                 count(*)::int as accounts_count,
                 count(*) filter (where a.platform = 'linkedin')::int as linkedin_accounts_count
               from account a
               where a.active
                 and (
                   a.owner_user_id = $1
                   or exists (
                     select 1 from account_member am
                     where am.account_id = a.id and am.user_id = $1
                   )
                 )`,
              [auth.user.id],
            )
          : client.query<{ accounts_count: number; linkedin_accounts_count: number }>(
              `select
                 count(*)::int as accounts_count,
                 count(*) filter (where platform = 'linkedin')::int as linkedin_accounts_count
               from account
               where active`,
            ),
        auth.user.role === "admin"
          ? client.query<{ cnt: number }>(
              `select count(*)::int as cnt
               from staged_upload
               where state = 'pending'`,
            )
          : Promise.resolve({ rows: [{ cnt: 0 }] }),
      ]);

      const byAccount: Record<string, number> = {};
      for (const row of byAccountRes.rows) {
        byAccount[String(row.account_id)] = row.cnt;
      }

      const byStatus: Record<string, number> = {};
      for (const row of byStatusRes.rows) {
        byStatus[String(row.overall_status_id)] = row.cnt;
      }

      const bySourceList: Record<string, number> = {};
      for (const row of byListRes.rows) {
        bySourceList[String(row.source_list_id)] = row.cnt;
      }

      return {
        timezone,
        total_leads: leadTotalsRes.rows[0]?.total_leads ?? 0,
        needs_review_leads: leadTotalsRes.rows[0]?.needs_review_leads ?? 0,
        by_account: byAccount,
        by_source_list: bySourceList,
        by_status: byStatus,
        drafts_due_today: draftsDueRes.rows[0]?.cnt ?? 0,
        follow_ups_due: followUpsDueRes.rows[0]?.cnt ?? 0,
        open_duplicates: openDuplicatesRes.rows[0]?.cnt ?? 0,
        unread_chat: unreadChatRes.rows[0]?.cnt ?? 0,
        accounts_count: accountsCountRes.rows[0]?.accounts_count ?? 0,
        linkedin_accounts_count: accountsCountRes.rows[0]?.linkedin_accounts_count ?? 0,
        pending_staged_uploads: pendingStagedRes.rows[0]?.cnt ?? 0,
      };
    });

    return jsonResponse(request, data, { cacheClass: "S" });
  } catch {
    return problems.internal("Failed to load sidebar counts.");
  }
}
