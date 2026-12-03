import { z } from "zod";
import { CHAT_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { ensureDefaultChatChannelId } from "@/lib/chat/channel";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const readBodySchema = z.object({
  last_read_msg: z.number().int().nonnegative(),
});

export async function POST(request: Request) {
  const auth = await requireAuth(request, { roles: CHAT_ROLES });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, readBodySchema);
  if (!parsed.ok) return parsed.response;

  try {
    const result = await withUserTx(auth.user.id, async (client) => {
      const channelId = await ensureDefaultChatChannelId(client);
      const res = await client.query<{ last_read_msg: string | number }>(
        `insert into chat_read_state (user_id, channel_id, last_read_msg)
         values ($1, $2, $3)
         on conflict (user_id, channel_id)
         do update set last_read_msg = greatest(chat_read_state.last_read_msg, excluded.last_read_msg)
         returning last_read_msg`,
        [auth.user.id, channelId, parsed.data.last_read_msg],
      );
      return {
        channel_id: channelId,
        last_read_msg: Number(res.rows[0].last_read_msg),
      };
    });

    return jsonResponse(request, result, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to update chat read state.");
  }
}
