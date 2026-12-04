import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES, WRITE_LEAD_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

function getAppTimezone(): string {
  const tz = process.env.APP_TIMEZONE?.trim() || "Asia/Karachi";
  return /^[A-Za-z0-9_/+:-]+$/.test(tz) ? tz : "Asia/Karachi";
}

const patchProfileSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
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

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return problems.badRequest("Invalid profile id.");
  const profileId = Number(id);
  const timezone = getAppTimezone();

  try {
    const outcome = await withReadQuery(async (client) => {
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
              and f.due_on <= (now() at time zone $2)::date) as follow_ups_due,
           (select count(*)::int from (
              select i.lead_id
              from interaction i
              where i.account_id = a.id
                and i.channel = 'linkedin'
                and i.direction = 'out'
                and (i.happened_at at time zone $2)::date = (now() at time zone $2)::date
              union
              select l.id as lead_id
              from lead l
              where l.account_id = a.id
                and l.deleted_at is null
                and (
                  (l.created_at at time zone $2)::date = (now() at time zone $2)::date
                  or exists (
                    select 1 from lead_channel lc
                    where lc.lead_id = l.id
                      and lc.account_id = a.id
                      and lc.date_contacted = (now() at time zone $2)::date
                  )
                )
            ) d_used) as daily_used,
           (select count(*)::int from (
              select i.lead_id
              from interaction i
              where i.account_id = a.id
                and i.channel = 'linkedin'
                and i.direction = 'out'
                and (i.happened_at at time zone $2)::date >= date_trunc('week', (now() at time zone $2))::date
              union
              select l.id as lead_id
              from lead l
              where l.account_id = a.id
                and l.deleted_at is null
                and (
                  (l.created_at at time zone $2)::date >= date_trunc('week', (now() at time zone $2))::date
                  or exists (
                    select 1 from lead_channel lc
                    where lc.lead_id = l.id
                      and lc.account_id = a.id
                      and lc.date_contacted >= date_trunc('week', (now() at time zone $2))::date
                  )
                )
            ) w_used) as weekly_used
         from account a
         left join app_user ou on ou.id = a.owner_user_id
         where a.id = $1 and a.platform = 'linkedin'`,
        [profileId, timezone],
      );
      if (res.rows.length === 0) return { kind: "not_found" as const };
      const r = res.rows[0];

      const memRes = await client.query<{
        user_id: string | number;
        name: string;
        role: string;
      }>(
        `select am.user_id, u.name, u.role
         from account_member am
         join app_user u on u.id = am.user_id
         where am.account_id = $1
         order by u.name asc`,
        [profileId],
      );
      const assignedUsers = memRes.rows.map((m) => ({
        id: Number(m.user_id),
        name: m.name,
        role: m.role,
      }));

      // Marketing can only view their own assigned account(s)
      if (auth.user.role === "marketing") {
        const isOwner =
          r.owner_user_id !== null && Number(r.owner_user_id) === auth.user.id;
        const isMember = assignedUsers.some((u) => u.id === auth.user.id);
        if (!isOwner && !isMember) {
          return { kind: "forbidden" as const };
        }
      }

      return {
        kind: "ok" as const,
        profile: {
          id: Number(r.id),
          name: r.name,
          platform: r.platform,
          owner_user_id:
            r.owner_user_id !== null ? Number(r.owner_user_id) : null,
          owner_name: r.owner_name,
          assigned_users: assignedUsers,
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
        },
      };
    });

    if (outcome.kind === "not_found") {
      return problems.notFound("LinkedIn profile not found.");
    }
    if (outcome.kind === "forbidden") {
      return problems.forbidden(
        "You can only view LinkedIn accounts assigned to you.",
      );
    }
    return jsonResponse(
      request,
      { profile: outcome.profile, timezone },
      { cacheClass: "S" },
    );
  } catch {
    return problems.internal("Failed to load LinkedIn profile.");
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(request, {
    roles: WRITE_LEAD_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return problems.badRequest("Invalid profile id.");
  const profileId = Number(id);

  const parsed = await readJsonBody(request, patchProfileSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const existing = await client.query<{
        id: string | number;
        name: string;
        owner_user_id: string | number | null;
        profile_url: string | null;
        headline: string | null;
        notes: string | null;
        daily_request_limit: number | null;
        weekly_request_limit: number | null;
        active: boolean;
        created_at: Date;
      }>(
        "select id, name, owner_user_id, profile_url, headline, notes, daily_request_limit, weekly_request_limit, active, created_at from account where id = $1 and platform = 'linkedin' for update",
        [profileId],
      );
      if (existing.rows.length === 0) return { kind: "not_found" as const };
      const cur = existing.rows[0];

      const canAssignUsers =
        auth.user.role === "admin" || auth.user.role === "manager";
      let nextOwnerId =
        cur.owner_user_id !== null ? Number(cur.owner_user_id) : null;

      if (canAssignUsers) {
        if (parsed.data.owner_user_id !== undefined) {
          nextOwnerId = parsed.data.owner_user_id;
        }
        const updatingMembers =
          parsed.data.member_user_ids !== undefined ||
          parsed.data.owner_user_id !== undefined;

        if (updatingMembers) {
          const targetIds = new Set<number>(parsed.data.member_user_ids ?? []);
          if (nextOwnerId) targetIds.add(nextOwnerId);

          if (targetIds.size > 0) {
            const idsArr = Array.from(targetIds);
            const uRes = await client.query<{ id: string | number }>(
              "select id from app_user where id = any($1::bigint[]) and active = true",
              [idsArr],
            );
            if (uRes.rows.length !== idsArr.length) {
              return { kind: "invalid_users" as const };
            }
          }

          if (parsed.data.member_user_ids !== undefined) {
            await client.query(
              "delete from account_member where account_id = $1",
              [profileId],
            );
          }
          for (const uid of targetIds) {
            await client.query(
              `insert into account_member (account_id, user_id)
               values ($1, $2)
               on conflict do nothing`,
              [profileId, uid],
            );
          }
        }
      }

      const nextName = parsed.data.name ?? cur.name;
      const nextUrl =
        parsed.data.profile_url !== undefined
          ? parsed.data.profile_url?.trim() || null
          : cur.profile_url;
      const nextHeadline =
        parsed.data.headline !== undefined
          ? parsed.data.headline?.trim() || null
          : cur.headline;
      const nextNotes =
        parsed.data.notes !== undefined
          ? parsed.data.notes?.trim() || null
          : cur.notes;
      const nextDaily =
        parsed.data.daily_request_limit !== undefined
          ? parsed.data.daily_request_limit
          : cur.daily_request_limit;
      const nextWeekly =
        parsed.data.weekly_request_limit !== undefined
          ? parsed.data.weekly_request_limit
          : cur.weekly_request_limit;

      const res = await client.query<{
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
        `update account
         set name = $2,
             owner_user_id = $3,
             profile_url = $4,
             headline = $5,
             notes = $6,
             daily_request_limit = $7,
             weekly_request_limit = $8
         where id = $1
         returning id, name, platform, owner_user_id, profile_url, headline, notes, daily_request_limit, weekly_request_limit, active, created_at`,
        [
          profileId,
          nextName,
          nextOwnerId,
          nextUrl,
          nextHeadline,
          nextNotes,
          nextDaily,
          nextWeekly,
        ],
      );
      const r = res.rows[0];
      return {
        kind: "ok" as const,
        profile: {
          id: Number(r.id),
          name: r.name,
          platform: r.platform,
          owner_user_id:
            r.owner_user_id !== null ? Number(r.owner_user_id) : null,
          profile_url: r.profile_url,
          headline: r.headline,
          notes: r.notes,
          daily_request_limit: r.daily_request_limit,
          weekly_request_limit: r.weekly_request_limit,
          active: r.active,
          created_at: r.created_at.toISOString(),
        },
      };
    });

    if (outcome.kind === "not_found") {
      return problems.notFound("LinkedIn profile not found.");
    }
    if (outcome.kind === "invalid_users") {
      return problems.badRequest(
        "Assigned users must be active team users created in Settings.",
        "invalid_assigned_users",
      );
    }
    return jsonResponse(request, { profile: outcome.profile }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to update LinkedIn profile.");
  }
}
