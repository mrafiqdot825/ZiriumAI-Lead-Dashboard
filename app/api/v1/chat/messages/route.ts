import { connection } from "next/server";
import { z } from "zod";
import { CHAT_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import {
  ensureDefaultChatChannelId,
  findDefaultChatChannelId,
  hydrateChatMessages,
  type RawChatMessageRow,
} from "@/lib/chat/channel";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { getIdempotencyKey, runWithIdempotency } from "@/lib/http/idempotency";
import { parseQuery, problems, readJsonBody } from "@/lib/http/problem";

const getQuerySchema = z.object({
  before_id: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .optional(),
  after_id: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .optional(),
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .refine((n) => n >= 1 && n <= 100)
    .optional()
    .default(50),
});

const postBodySchema = z.object({
  body: z.string().trim().min(1, "Message cannot be empty.").max(4000),
  lead_id: z.number().int().positive().nullable().optional(),
  mentions: z.array(z.number().int().positive()).max(50).optional(),
});

const SELECT_CHAT_SQL = `
  select
    m.id,
    m.channel_id,
    m.author_id,
    u.name as author_name,
    m.body,
    m.created_at,
    m.edited_at,
    m.deleted_at,
    m.lead_id,
    l.display_name as lead_display_name,
    c.name as lead_company_name,
    s.label as lead_status_label
  from chat_message m
  left join app_user u on u.id = m.author_id
  left join lead l on l.id = m.lead_id and l.deleted_at is null
  left join company c on c.id = l.company_id
  left join status s on s.id = l.overall_status_id
`;

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: CHAT_ROLES });
  if (!auth.ok) return auth.response;

  const parsed = parseQuery(request, getQuerySchema);
  if (!parsed.ok) return parsed.response;

  const q = parsed.data;
  if (q.after_id !== undefined && q.before_id !== undefined) {
    return problems.badRequest(
      "Provide either before_id or after_id, not both.",
    );
  }

  const isPoll = q.after_id !== undefined;

  try {
    const payload = await withReadQuery(async (client) => {
      const channelId = await findDefaultChatChannelId(client);
      if (channelId === null) {
        const usersRes = isPoll
          ? { rows: [] as Array<{ id: string | number; name: string; role: string }> }
          : await client.query<{ id: string | number; name: string; role: string }>(
              "select id, name, role from app_user where active = true order by name",
            );
        return {
          channel_id: null,
          messages: [],
          has_more: false,
          next_before_id: null,
          last_read_msg: 0,
          users: usersRes.rows.map((u) => ({
            id: Number(u.id),
            name: u.name,
            role: u.role,
          })),
        };
      }

      if (isPoll) {
        const rowsRes = await client.query<RawChatMessageRow>(
          `${SELECT_CHAT_SQL}
           where m.channel_id = $1 and m.id > $2
           order by m.id asc
           limit $3`,
          [channelId, q.after_id, q.limit],
        );
        const messages = await hydrateChatMessages(client, rowsRes.rows);
        return {
          channel_id: channelId,
          messages,
          has_more: false,
          next_before_id: null,
        };
      }

      const rowsRes =
        q.before_id !== undefined
          ? await client.query<RawChatMessageRow>(
              `${SELECT_CHAT_SQL}
               where m.channel_id = $1 and m.id < $2
               order by m.id desc
               limit $3`,
              [channelId, q.before_id, q.limit + 1],
            )
          : await client.query<RawChatMessageRow>(
              `${SELECT_CHAT_SQL}
               where m.channel_id = $1
               order by m.id desc
               limit $2`,
              [channelId, q.limit + 1],
            );

      const hasMore = rowsRes.rows.length > q.limit;
      const slice = hasMore ? rowsRes.rows.slice(0, q.limit) : rowsRes.rows;
      const chronological = [...slice].reverse();
      const messages = await hydrateChatMessages(client, chronological);

      const readRes = await client.query<{ last_read_msg: string | number }>(
        "select last_read_msg from chat_read_state where user_id = $1 and channel_id = $2",
        [auth.user.id, channelId],
      );
      const usersRes = await client.query<{
        id: string | number;
        name: string;
        role: string;
      }>("select id, name, role from app_user where active = true order by name");

      return {
        channel_id: channelId,
        messages,
        has_more: hasMore,
        next_before_id: messages.length > 0 ? messages[0].id : null,
        last_read_msg:
          readRes.rows.length > 0 ? Number(readRes.rows[0].last_read_msg) : 0,
        users: usersRes.rows.map((u) => ({
          id: Number(u.id),
          name: u.name,
          role: u.role,
        })),
      };
    });

    return jsonResponse(request, payload, {
      cacheClass: isPoll ? "N" : "R",
    });
  } catch {
    return problems.internal("Failed to load chat messages.");
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, {
    roles: CHAT_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, postBodySchema);
  if (!parsed.ok) return parsed.response;

  const idempotencyKey = getIdempotencyKey(request);

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      return runWithIdempotency<Record<string, unknown>>(
        client,
        {
          userId: auth.user.id,
          key: idempotencyKey,
          method: "POST",
          path: "/api/v1/chat/messages",
        },
        async () => {
          const channelId = await ensureDefaultChatChannelId(client);
          let leadId: number | null = parsed.data.lead_id ?? null;

          // Auto-detect /leads/<id> link if lead_id was not explicitly passed
          if (leadId === null) {
            const match = parsed.data.body.match(/\/leads\/(\d+)\b/);
            if (match) {
              const candidate = Number(match[1]);
              const exists = await client.query<{ id: string | number }>(
                "select id from lead where id = $1 and deleted_at is null",
                [candidate],
              );
              if (exists.rows.length > 0) {
                leadId = candidate;
              }
            }
          } else {
            const exists = await client.query<{ id: string | number }>(
              "select id from lead where id = $1 and deleted_at is null",
              [leadId],
            );
            if (exists.rows.length === 0) {
              leadId = null;
            }
          }

          const inserted = await client.query<{ id: string | number }>(
            `insert into chat_message (channel_id, lead_id, author_id, body)
             values ($1, $2, $3, $4)
             returning id`,
            [channelId, leadId, auth.user.id, parsed.data.body],
          );
          const msgId = Number(inserted.rows[0].id);

          const uniqueMentions = Array.from(new Set(parsed.data.mentions ?? []));
          if (uniqueMentions.length > 0) {
            await client.query(
              `insert into chat_mention (message_id, user_id)
               select $1, u.id
               from app_user u
               where u.id = any($2::bigint[]) and u.active = true
               on conflict do nothing`,
              [msgId, uniqueMentions],
            );
          }

          // Advance sender's read marker monotonically
          await client.query(
            `insert into chat_read_state (user_id, channel_id, last_read_msg)
             values ($1, $2, $3)
             on conflict (user_id, channel_id)
             do update set last_read_msg = greatest(chat_read_state.last_read_msg, excluded.last_read_msg)`,
            [auth.user.id, channelId, msgId],
          );

          const rowRes = await client.query<RawChatMessageRow>(
            `${SELECT_CHAT_SQL} where m.id = $1`,
            [msgId],
          );
          const [message] = await hydrateChatMessages(client, rowRes.rows);

          return {
            status: 201,
            body: { message },
          };
        },
      );
    });

    return jsonResponse(request, outcome.body, {
      cacheClass: "N",
      status: outcome.status,
    });
  } catch {
    return problems.internal("Failed to send chat message.");
  }
}
