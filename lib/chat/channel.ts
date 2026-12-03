import "server-only";
import type { PoolClient } from "pg";

export interface ChatMessageDto {
  id: number;
  channel_id: number;
  author_id: number | null;
  author_name: string;
  body: string;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  lead: {
    id: number;
    display_name: string;
    company_name: string | null;
    overall_status_label: string | null;
  } | null;
  mentions: Array<{ user_id: number; name: string }>;
}

export interface RawChatMessageRow {
  id: string | number;
  channel_id: string | number;
  author_id: string | number | null;
  author_name: string | null;
  body: string;
  created_at: Date;
  edited_at: Date | null;
  deleted_at: Date | null;
  lead_id: string | number | null;
  lead_display_name: string | null;
  lead_company_name: string | null;
  lead_status_label: string | null;
}

export async function findDefaultChatChannelId(
  client: PoolClient,
): Promise<number | null> {
  const res = await client.query<{ id: string | number }>(
    `select id from chat_channel order by case when name = 'general' then 0 else 1 end, id limit 1`,
  );
  return res.rows.length > 0 ? Number(res.rows[0].id) : null;
}

export async function ensureDefaultChatChannelId(
  client: PoolClient,
): Promise<number> {
  const existing = await findDefaultChatChannelId(client);
  if (existing !== null) return existing;

  const inserted = await client.query<{ id: string | number }>(
    `insert into chat_channel (name)
     values ('general')
     on conflict (name) do update set name = excluded.name
     returning id`,
  );
  return Number(inserted.rows[0].id);
}

export async function hydrateChatMessages(
  client: PoolClient,
  rows: RawChatMessageRow[],
): Promise<ChatMessageDto[]> {
  if (rows.length === 0) return [];

  const msgIds = rows.map((r) => Number(r.id));
  const mentionRes = await client.query<{
    message_id: string | number;
    user_id: string | number;
    name: string;
  }>(
    `select cm.message_id, cm.user_id, u.name
     from chat_mention cm
     join app_user u on u.id = cm.user_id
     where cm.message_id = any($1::bigint[])
     order by u.name`,
    [msgIds],
  );

  const mentionsByMsg = new Map<number, Array<{ user_id: number; name: string }>>();
  for (const m of mentionRes.rows) {
    const mid = Number(m.message_id);
    const list = mentionsByMsg.get(mid) ?? [];
    list.push({ user_id: Number(m.user_id), name: m.name });
    mentionsByMsg.set(mid, list);
  }

  return rows.map((r) => {
    const id = Number(r.id);
    const isDeleted = r.deleted_at !== null;
    return {
      id,
      channel_id: Number(r.channel_id),
      author_id: r.author_id !== null ? Number(r.author_id) : null,
      author_name: r.author_name ?? "Former member",
      body: isDeleted ? "" : r.body,
      created_at: r.created_at.toISOString(),
      edited_at: r.edited_at ? r.edited_at.toISOString() : null,
      deleted_at: r.deleted_at ? r.deleted_at.toISOString() : null,
      lead:
        !isDeleted && r.lead_id !== null && r.lead_display_name
          ? {
              id: Number(r.lead_id),
              display_name: r.lead_display_name,
              company_name: r.lead_company_name,
              overall_status_label: r.lead_status_label,
            }
          : null,
      mentions: isDeleted ? [] : (mentionsByMsg.get(id) ?? []),
    };
  });
}
