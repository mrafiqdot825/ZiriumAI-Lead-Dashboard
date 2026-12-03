import { z } from "zod";
import { CHAT_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { hydrateChatMessages, type RawChatMessageRow } from "@/lib/chat/channel";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const patchBodySchema = z.object({
  body: z.string().trim().min(1, "Message cannot be empty.").max(4000),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(request, {
    roles: CHAT_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return problems.badRequest("Invalid message id.");
  }
  const msgId = Number(id);

  const parsed = await readJsonBody(request, patchBodySchema);
  if (!parsed.ok) return parsed.response;

  try {
    const result = await withUserTx(auth.user.id, async (client) => {
      const existing = await client.query<{
        id: string | number;
        author_id: string | number | null;
        deleted_at: Date | null;
      }>(
        "select id, author_id, deleted_at from chat_message where id = $1 for update",
        [msgId],
      );

      if (existing.rows.length === 0) return { kind: "not_found" as const };
      const row = existing.rows[0];
      if (row.deleted_at !== null) return { kind: "deleted" as const };
      if (Number(row.author_id) !== auth.user.id) {
        return { kind: "forbidden" as const };
      }

      await client.query(
        `update chat_message
         set body = $2, edited_at = now()
         where id = $1`,
        [msgId, parsed.data.body],
      );

      const fullRes = await client.query<RawChatMessageRow>(
        `select
           m.id, m.channel_id, m.author_id, u.name as author_name,
           m.body, m.created_at, m.edited_at, m.deleted_at,
           m.lead_id, l.display_name as lead_display_name,
           c.name as lead_company_name, s.label as lead_status_label
         from chat_message m
         left join app_user u on u.id = m.author_id
         left join lead l on l.id = m.lead_id and l.deleted_at is null
         left join company c on c.id = l.company_id
         left join status s on s.id = l.overall_status_id
         where m.id = $1`,
        [msgId],
      );
      const [message] = await hydrateChatMessages(client, fullRes.rows);
      return { kind: "ok" as const, message };
    });

    if (result.kind === "not_found") {
      return problems.notFound("Chat message not found.");
    }
    if (result.kind === "deleted") {
      return problems.conflict("Deleted messages cannot be edited.", "message_deleted");
    }
    if (result.kind === "forbidden") {
      return problems.forbidden("You can only edit your own messages.");
    }

    return jsonResponse(request, { message: result.message }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to edit chat message.");
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(request, {
    roles: CHAT_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return problems.badRequest("Invalid message id.");
  }
  const msgId = Number(id);

  try {
    const result = await withUserTx(auth.user.id, async (client) => {
      const existing = await client.query<{
        id: string | number;
        author_id: string | number | null;
        deleted_at: Date | null;
      }>(
        "select id, author_id, deleted_at from chat_message where id = $1 for update",
        [msgId],
      );

      if (existing.rows.length === 0) return { kind: "not_found" as const };
      const row = existing.rows[0];
      const isOwner = Number(row.author_id) === auth.user.id;
      const isAdmin = auth.user.role === "admin";
      if (!isOwner && !isAdmin) {
        return { kind: "forbidden" as const };
      }

      if (row.deleted_at === null) {
        await client.query(
          "update chat_message set deleted_at = now() where id = $1",
          [msgId],
        );
      }

      return { kind: "ok" as const, id: msgId };
    });

    if (result.kind === "not_found") {
      return problems.notFound("Chat message not found.");
    }
    if (result.kind === "forbidden") {
      return problems.forbidden(
        "Only the author or an admin can delete this message.",
      );
    }

    return jsonResponse(
      request,
      { id: result.id, deleted: true },
      { cacheClass: "N" },
    );
  } catch {
    return problems.internal("Failed to delete chat message.");
  }
}
