import "server-only";
import type { PoolClient } from "pg";

export type ReportGranularity = "daily" | "weekly";

export interface ActivityReportRow {
  period: string;
  account_id: number | null;
  account_name: string;
  requests_sent: number;
  messages_sent: number;
  replies: number;
  meetings: number;
  notes: number;
}

export interface FunnelReportRow {
  group_id: number;
  group_name: string;
  total_leads: number;
  contacted: number;
  replied: number;
  meeting: number;
  won: number;
  reply_rate_pct: number;
  meeting_rate_pct: number;
  win_rate_pct: number;
}

export interface LegacyActivityRow {
  account_id: number;
  account_name: string;
  day: string;
  requests_sent: number;
  accepted_or_messages_sent: number;
  meetings_booked: number;
  replied: number;
  left_on_seen: number;
  not_interested: number;
  flags: string[];
}

export interface ReportsPayload {
  from: string;
  to: string;
  granularity: ReportGranularity;
  timezone: string;
  activity: ActivityReportRow[];
  funnel_by_account: FunnelReportRow[];
  funnel_by_list: FunnelReportRow[];
  legacy_daily: LegacyActivityRow[];
}

export function getAppTimezone(): string {
  const tz = process.env.APP_TIMEZONE?.trim() || "Asia/Karachi";
  return /^[A-Za-z0-9_/+:-]+$/.test(tz) ? tz : "Asia/Karachi";
}

export function pct(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

export async function fetchReports(
  client: PoolClient,
  params: { from: string; to: string; granularity: ReportGranularity },
): Promise<ReportsPayload> {
  const timezone = getAppTimezone();
  const truncUnit = params.granularity === "weekly" ? "week" : "day";

  const activityRes = await client.query<{
    period: Date | string;
    account_id: string | number | null;
    account_name: string | null;
    requests_sent: number;
    messages_sent: number;
    replies: number;
    meetings: number;
    notes: number;
  }>(
    `with events as (
       select
         date_trunc('${truncUnit}', (i.happened_at at time zone $3))::date as period,
         coalesce(i.account_id, l.account_id) as account_id,
         case when i.kind = 'message' and i.direction = 'out' then 1 else 0 end as messages_sent,
         case when i.kind = 'reply' or i.direction = 'in' then 1 else 0 end as replies,
         case when i.kind = 'meeting' then 1 else 0 end as meetings,
         case when i.kind = 'note' then 1 else 0 end as notes,
         0 as requests_sent
       from interaction i
       join lead l on l.id = i.lead_id and l.deleted_at is null
       where (i.happened_at at time zone $3)::date between $1::date and $2::date
       union all
       select
         date_trunc('${truncUnit}', lc.date_contacted::timestamp)::date as period,
         coalesce(lc.account_id, l.account_id) as account_id,
         0 as messages_sent,
         0 as replies,
         0 as meetings,
         0 as notes,
         case when s.code = 'requested' then 1 else 0 end as requests_sent
       from lead_channel lc
       join lead l on l.id = lc.lead_id and l.deleted_at is null
       left join status s on s.id = lc.status_id
       where lc.date_contacted between $1::date and $2::date
     )
     select
       e.period,
       e.account_id,
       coalesce(a.name, 'Unassigned') as account_name,
       coalesce(sum(e.requests_sent), 0)::int as requests_sent,
       coalesce(sum(e.messages_sent), 0)::int as messages_sent,
       coalesce(sum(e.replies), 0)::int as replies,
       coalesce(sum(e.meetings), 0)::int as meetings,
       coalesce(sum(e.notes), 0)::int as notes
     from events e
     left join account a on a.id = e.account_id
     group by e.period, e.account_id, a.name
     order by e.period desc, account_name asc`,
    [params.from, params.to, timezone],
  );

  const funnelAccountRes = await client.query<{
    group_id: string | number;
    group_name: string;
    total_leads: number;
    contacted: number;
    replied: number;
    meeting: number;
    won: number;
  }>(
    `select
       a.id as group_id,
       a.name as group_name,
       count(l.id)::int as total_leads,
       count(l.id) filter (where s.sort_order between 1 and 19)::int as contacted,
       count(l.id) filter (where s.sort_order between 5 and 19)::int as replied,
       count(l.id) filter (where s.sort_order between 6 and 19)::int as meeting,
       count(l.id) filter (where s.code = 'won')::int as won
     from account a
     left join lead l on l.account_id = a.id and l.deleted_at is null
     left join status s on s.id = l.overall_status_id
     where a.active = true
     group by a.id, a.name
     order by total_leads desc, a.name asc`,
  );

  const funnelListRes = await client.query<{
    group_id: string | number;
    group_name: string;
    total_leads: number;
    contacted: number;
    replied: number;
    meeting: number;
    won: number;
  }>(
    `select
       sl.id as group_id,
       sl.name as group_name,
       count(distinct l.id)::int as total_leads,
       count(distinct l.id) filter (where s.sort_order between 1 and 19)::int as contacted,
       count(distinct l.id) filter (where s.sort_order between 5 and 19)::int as replied,
       count(distinct l.id) filter (where s.sort_order between 6 and 19)::int as meeting,
       count(distinct l.id) filter (where s.code = 'won')::int as won
     from source_list sl
     left join lead_source ls on ls.source_list_id = sl.id
     left join lead l on l.id = ls.lead_id and l.deleted_at is null
     left join status s on s.id = l.overall_status_id
     where sl.archived = false
     group by sl.id, sl.name
     order by total_leads desc, sl.name asc`,
  );

  const legacyRes = await client.query<{
    account_id: string | number;
    account_name: string;
    day: Date | string;
    requests_sent: number | null;
    accepted_or_messages_sent: number | null;
    meetings_booked: number | null;
    replied: number | null;
    left_on_seen: number | null;
    not_interested: number | null;
    flags: string[] | null;
  }>(
    `select
       d.account_id,
       a.name as account_name,
       d.day,
       d.requests_sent,
       d.accepted_or_messages_sent,
       d.meetings_booked,
       d.replied,
       d.left_on_seen,
       d.not_interested,
       d.flags
     from legacy_activity_daily d
     join account a on a.id = d.account_id
     order by d.day desc, a.name asc
     limit 200`,
  );

  const toDateStr = (v: Date | string) =>
    v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);

  const mapFunnel = (
    rows: Array<{
      group_id: string | number;
      group_name: string;
      total_leads: number;
      contacted: number;
      replied: number;
      meeting: number;
      won: number;
    }>,
  ): FunnelReportRow[] =>
    rows.map((r) => ({
      group_id: Number(r.group_id),
      group_name: r.group_name,
      total_leads: r.total_leads,
      contacted: r.contacted,
      replied: r.replied,
      meeting: r.meeting,
      won: r.won,
      reply_rate_pct: pct(r.replied, r.contacted),
      meeting_rate_pct: pct(r.meeting, r.replied),
      win_rate_pct: pct(r.won, r.total_leads),
    }));

  return {
    from: params.from,
    to: params.to,
    granularity: params.granularity,
    timezone,
    activity: activityRes.rows.map((r) => ({
      period: toDateStr(r.period),
      account_id: r.account_id !== null ? Number(r.account_id) : null,
      account_name: r.account_name ?? "Unassigned",
      requests_sent: r.requests_sent,
      messages_sent: r.messages_sent,
      replies: r.replies,
      meetings: r.meetings,
      notes: r.notes,
    })),
    funnel_by_account: mapFunnel(funnelAccountRes.rows),
    funnel_by_list: mapFunnel(funnelListRes.rows),
    legacy_daily: legacyRes.rows.map((r) => ({
      account_id: Number(r.account_id),
      account_name: r.account_name,
      day: toDateStr(r.day),
      requests_sent: r.requests_sent ?? 0,
      accepted_or_messages_sent: r.accepted_or_messages_sent ?? 0,
      meetings_booked: r.meetings_booked ?? 0,
      replied: r.replied ?? 0,
      left_on_seen: r.left_on_seen ?? 0,
      not_interested: r.not_interested ?? 0,
      flags: r.flags ?? [],
    })),
  };
}
