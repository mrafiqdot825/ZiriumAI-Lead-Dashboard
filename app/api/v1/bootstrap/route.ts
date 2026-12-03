import { connection } from "next/server";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import type { BootstrapResponse } from "@/lib/api/types";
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

  try {
    const data = await withReadQuery<BootstrapResponse>(async (client) => {
      const accountsRes =
        auth.user.role === "marketing"
          ? await client.query<{
              id: string | number;
              name: string;
              platform: string;
              owner_user_id: string | number | null;
              daily_request_limit: number | null;
              weekly_request_limit: number | null;
            }>(
              `select id, name, platform, owner_user_id, daily_request_limit, weekly_request_limit
               from account
               where active = true
                 and (
                   owner_user_id = $1
                   or exists (
                     select 1 from account_member am
                     where am.account_id = account.id and am.user_id = $1
                   )
                 )
               order by platform, name`,
              [auth.user.id],
            )
          : await client.query<{
              id: string | number;
              name: string;
              platform: string;
              owner_user_id: string | number | null;
              daily_request_limit: number | null;
              weekly_request_limit: number | null;
            }>(
              `select id, name, platform, owner_user_id, daily_request_limit, weekly_request_limit
               from account
               where active = true
               order by platform, name`,
            );
      const listsRes = await client.query<{
        id: string | number;
        name: string;
        kind: string | null;
      }>(
        `select id, name, kind
         from source_list
         where archived = false
         order by name`,
      );
      const statusesRes = await client.query<{
        id: number;
        code: string;
        label: string;
        sort_order: number;
        kind:
          | "open"
          | "closed_positive"
          | "closed_negative"
          | "closed_soft"
          | "channel_blocked";
        color: string | null;
      }>(
        `select id, code, label, sort_order, kind, color
         from status
         order by sort_order, id`,
      );
      const tagsRes = await client.query<{ id: string | number; name: string }>(
        `select id, name from tag order by name`,
      );
      const fieldsRes = await client.query<{
        id: string | number;
        key: string;
        label: string;
        type: "text" | "number" | "date" | "dropdown" | "tag";
        options: unknown;
      }>(
        `select id, key, label, type, options from custom_field_def order by id`,
      );
      const templatesRes = await client.query<{
        id: string | number;
        name: string;
        channel: string;
        max_len: number | null;
      }>(
        `select id, name, channel, max_len
         from template
         where active = true
         order by channel, name`,
      );
      const viewsRes = await client.query<{
        id: string | number;
        owner_id: string | number;
        name: string;
        filter: Record<string, unknown>;
        shared: boolean;
      }>(
        `select id, owner_id, name, filter, shared
         from saved_view
         where owner_id = $1 or shared = true
         order by shared desc, name`,
        [auth.user.id],
      );

      return {
        user: auth.user,
        timezone: getAppTimezone(),
        accounts: accountsRes.rows.map((r) => ({
          id: Number(r.id),
          name: r.name,
          platform: r.platform,
          owner_user_id: r.owner_user_id !== null ? Number(r.owner_user_id) : null,
          daily_request_limit: r.daily_request_limit,
          weekly_request_limit: r.weekly_request_limit,
        })),
        source_lists: listsRes.rows.map((r) => ({
          id: Number(r.id),
          name: r.name,
          kind: r.kind,
        })),
        statuses: statusesRes.rows.map((r) => ({
          id: Number(r.id),
          code: r.code,
          label: r.label,
          sort_order: r.sort_order,
          kind: r.kind,
          color: r.color,
        })),
        tags: tagsRes.rows.map((r) => ({
          id: Number(r.id),
          name: r.name,
        })),
        custom_fields: fieldsRes.rows.map((r) => ({
          id: Number(r.id),
          key: r.key,
          label: r.label,
          type: r.type,
          options: r.options,
        })),
        templates: templatesRes.rows.map((r) => ({
          id: Number(r.id),
          name: r.name,
          channel: r.channel,
          max_len: r.max_len,
        })),
        saved_views: viewsRes.rows.map((r) => ({
          id: Number(r.id),
          owner_id: Number(r.owner_id),
          name: r.name,
          filter: r.filter,
          shared: r.shared,
        })),
      };
    });

    return jsonResponse(request, data, { cacheClass: "L" });
  } catch {
    return problems.internal("Failed to load bootstrap data.");
  }
}
