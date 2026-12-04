import { connection } from "next/server";
import { z } from "zod";
import { ADMIN_ONLY_ROLES, READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

function getAppTimezone(): string {
  const tz = process.env.APP_TIMEZONE?.trim() || "Asia/Karachi";
  return /^[A-Za-z0-9_/+:-]+$/.test(tz) ? tz : "Asia/Karachi";
}

const createProfileSchema = z.object({
  name: z.string().trim().min(1, "Profile name is required.").max(120),
  profile_url: z
    .string()
    .trim()
    .max(500)
    .refine(
      (v) => v === "" || /^https?:\/\/(www\.)?linkedin\.com\//i.test(v),
      "Enter a valid LinkedIn URL (https://linkedin.com/in/...).",
    )
    .nullable()
    .optional(),
  headline: z.string().trim().max(240).nullable().optional(),
  daily_request_limit: z.number().int().positive().nullable().optional(),
  weekly_request_limit: z.number().int().positive().nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  owner_user_id: z.number().int().positive().nullable().optional(),
  member_user_ids: z.array(z.number().int().positive()).max(50).optional(),
});

interface LinkedInProfileRow {
  id: string | number;
  name: string;
  platform: string;
  owner_user_id: string | number | null;
  owner_name: string | null;
  profile_url: string | null;
  headline: string | null;
  notes: string | null;
  daily_request_limit: number | null;
  weekly_request_limit: number | null;
  active: boolean;
  created_at: Date;
  leads_count: number;
  replies_count: number;
  drafts_count: number;
  follow_ups_due: number;
  daily_used: number;
  weekly_used: number;
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const timezone = getAppTimezone();
  const isMarketing = auth.user.role === "marketing";

  try {
    const items = await withReadQuery(async (client) => {
      const marketingFilter = isMarketing
        ? `and (
             a.owner_user_id = $2
             or exists (
               select 1 from account_member am
               where am.account_id = a.id and am.user_id = $2
             )
           )`
        : "";
      const params: unknown[] = isMarketing ? [timezone, auth.user.id] : [timezone];

      const res = await client.query<LinkedInProfileRow>(
        `select
           a.id,
           a.name,
           a.platform,
           a.owner_user_id,
           ou.name as owner_name,
           a.profile_url,
           a.headline,
           a.notes,
           a.daily_request_limit,
           a.weekly_request_limit,
           a.active,
           a.created_at,
           (select count(*)::int from lead l where l.account_id = a.id and l.deleted_at is null) as leads_count,
           (select count(*)::int
            from lead l
            join status s on s.id = l.overall_status_id
            where l.account_id = a.id and l.deleted_at is null and s.code = 'replied') as replies_count,
           (select count(*)::int
            from draft d
            join lead l on l.id = d.lead_id and l.deleted_at is null
            where coalesce(d.account_id, l.account_id) = a.id
              and d.state in ('draft', 'ready')) as drafts_count,
           (select count(*)::int
            from follow_up f
            join lead l on l.id = f.lead_id and l.deleted_at is null
            where l.account_id = a.id
              and f.state = 'open'
              and f.due_on <= (now() at time zone $1)::date) as follow_ups_due,
           (select count(*)::int from (
              select i.lead_id
              from interaction i
              where i.account_id = a.id
                and i.channel = 'linkedin'
                and i.direction = 'out'
                and (i.happened_at at time zone $1)::date = (now() at time zone $1)::date
              union
              select l.id as lead_id
              from lead l
              where l.account_id = a.id
                and l.deleted_at is null
                and (
                  (l.created_at at time zone $1)::date = (now() at time zone $1)::date
                  or exists (
                    select 1 from lead_channel lc
                    where lc.lead_id = l.id
                      and lc.account_id = a.id
                      and lc.date_contacted = (now() at time zone $1)::date
                  )
                )
            ) d_used) as daily_used,
           (select count(*)::int from (
              select i.lead_id
              from interaction i
              where i.account_id = a.id
                and i.channel = 'linkedin'
                and i.direction = 'out'
                and (i.happened_at at time zone $1)::date >= date_trunc('week', (now() at time zone $1))::date
              union
              select l.id as lead_id
              from lead l
              where l.account_id = a.id
                and l.deleted_at is null
                and (
                  (l.created_at at time zone $1)::date >= date_trunc('week', (now() at time zone $1))::date
                  or exists (
                    select 1 from lead_channel lc
                    where lc.lead_id = l.id
                      and lc.account_id = a.id
                      and lc.date_contacted >= date_trunc('week', (now() at time zone $1))::date
                  )
                )
            ) w_used) as weekly_used
         from account a
         left join app_user ou on ou.id = a.owner_user_id
         where a.platform = 'linkedin'
           and a.active = true
           ${marketingFilter}
         order by a.name asc`,
        params,
      );

      const accIds = res.rows.map((r) => Number(r.id));
      const membersByAcc = new Map<
        number,
        Array<{ id: number; name: string; role: string }>
      >();

      if (accIds.length > 0) {
        const memRes = await client.query<{
          account_id: string | number;
          user_id: string | number;
          name: string;
          role: string;
        }>(
          `select am.account_id, am.user_id, u.name, u.role
           from account_member am
           join app_user u on u.id = am.user_id
           where am.account_id = any($1::bigint[])
           order by u.name asc`,
          [accIds],
        );
        for (const m of memRes.rows) {
          const aid = Number(m.account_id);
          const list = membersByAcc.get(aid) ?? [];
          list.push({ id: Number(m.user_id), name: m.name, role: m.role });
          membersByAcc.set(aid, list);
        }
      }

      return res.rows.map((r) => {
        const id = Number(r.id);
        return {
          id,
          name: r.name,
          platform: r.platform,
          owner_user_id:
            r.owner_user_id !== null ? Number(r.owner_user_id) : null,
          owner_name: r.owner_name,
          assigned_users: membersByAcc.get(id) ?? [],
          profile_url: r.profile_url,
          headline: r.headline,
          notes: r.notes,
          daily_request_limit: r.daily_request_limit,
          weekly_request_limit: r.weekly_request_limit,
          active: r.active,
          created_at: r.created_at.toISOString(),
          leads_count: r.leads_count,
          replies_count: r.replies_count,
          drafts_count: r.drafts_count,
          follow_ups_due: r.follow_ups_due,
          daily_used: r.daily_used,
          weekly_used: r.weekly_used,
        };
      });
    });

    return jsonResponse(request, { items, timezone }, { cacheClass: "S" });
  } catch {
    return problems.internal("Failed to load LinkedIn profiles.");
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, createProfileSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const dup = await client.query<{ id: string | number }>(
        "select id from account where platform = 'linkedin' and lower(name) = lower($1)",
        [parsed.data.name],
      );
      if (dup.rows.length > 0) return { kind: "duplicate" as const };

      // Validate that all assigned users exist and are active users in Settings (app_user)
      const requestedUserIds = new Set<number>();
      if (parsed.data.owner_user_id) {
        requestedUserIds.add(parsed.data.owner_user_id);
      }
      for (const uid of parsed.data.member_user_ids ?? []) {
        requestedUserIds.add(uid);
      }

      const validUsersMap = new Map<
        number,
        { id: number; name: string; role: string }
      >();
      if (requestedUserIds.size > 0) {
        const idsArr = Array.from(requestedUserIds);
        const uRes = await client.query<{
          id: string | number;
          name: string;
          role: string;
        }>(
          "select id, name, role from app_user where id = any($1::bigint[]) and active = true",
          [idsArr],
        );
        for (const u of uRes.rows) {
          validUsersMap.set(Number(u.id), {
            id: Number(u.id),
            name: u.name,
            role: u.role,
          });
        }
        if (validUsersMap.size !== idsArr.length) {
          return { kind: "invalid_users" as const };
        }
      }

      const ownerId = parsed.data.owner_user_id ?? null;
      const cleanUrl = parsed.data.profile_url?.trim() || null;
      const cleanHeadline = parsed.data.headline?.trim() || null;
      const cleanNotes = parsed.data.notes?.trim() || null;

      const ins = await client.query<{
        id: string | number;
        name: string;
        platform: string;
        owner_user_id: string | number | null;
        profile_url: string | null;
        headline: string | null;
        notes: string | null;
        daily_request_limit: number | null;
        weekly_request_limit: number | null;
        active: boolean;
        created_at: Date;
      }>(
        `insert into account
           (name, platform, owner_user_id, profile_url, headline, notes, daily_request_limit, weekly_request_limit, active)
         values ($1, 'linkedin', $2, $3, $4, $5, $6, $7, true)
         returning id, name, platform, owner_user_id, profile_url, headline, notes, daily_request_limit, weekly_request_limit, active, created_at`,
        [
          parsed.data.name,
          ownerId,
          cleanUrl,
          cleanHeadline,
          cleanNotes,
          parsed.data.daily_request_limit ?? null,
          parsed.data.weekly_request_limit ?? null,
        ],
      );
      const r = ins.rows[0];
      const accId = Number(r.id);

      for (const uid of requestedUserIds) {
        await client.query(
          `insert into account_member (account_id, user_id)
           values ($1, $2)
           on conflict do nothing`,
          [accId, uid],
        );
      }

      await client.query(
        `insert into activity_log (user_id, event_type, sentence)
         values ($1, 'linkedin_profile_created', $2)`,
        [
          auth.user.id,
          `${auth.user.name} added LinkedIn profile "${r.name}".`,
        ],
      );

      const assignedUsers = Array.from(validUsersMap.values()).sort((a, b) =>
        a.name.localeCompare(b.name),
      );

      return {
        kind: "ok" as const,
        profile: {
          id: accId,
          name: r.name,
          platform: r.platform,
          owner_user_id: ownerId,
          owner_name: ownerId ? (validUsersMap.get(ownerId)?.name ?? null) : null,
          assigned_users: assignedUsers,
          profile_url: r.profile_url,
          headline: r.headline,
          notes: r.notes,
          daily_request_limit: r.daily_request_limit,
          weekly_request_limit: r.weekly_request_limit,
          active: r.active,
          created_at: r.created_at.toISOString(),
          leads_count: 0,
          replies_count: 0,
          drafts_count: 0,
          follow_ups_due: 0,
          daily_used: 0,
          weekly_used: 0,
        },
      };
    });

    if (outcome.kind === "duplicate") {
      return problems.conflict(
        "A LinkedIn profile with this name already exists.",
        "account_exists",
      );
    }
    if (outcome.kind === "invalid_users") {
      return problems.badRequest(
        "Assigned users must be active team users created in Settings.",
        "invalid_assigned_users",
      );
    }

    return jsonResponse(
      request,
      { profile: outcome.profile },
      { cacheClass: "N", status: 201 },
    );
  } catch {
    return problems.internal("Failed to create LinkedIn profile.");
  }
}
