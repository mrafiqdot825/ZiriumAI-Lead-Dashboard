import { z } from "zod";
import { ADMIN_ONLY_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const resolveSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  import_batch_id: z.number().int().positive().nullable().optional(),
  reject_reason: z.string().trim().max(500).nullable().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(request, {
    roles: ADMIN_ONLY_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return problems.badRequest("Invalid staged upload id.");
  const stagedId = Number(id);

  const parsed = await readJsonBody(request, resolveSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const outcome = await withUserTx(auth.user.id, async (client) => {
      const existing = await client.query<{
        id: string | number;
        file_name: string;
        sheet_name: string;
        state: string;
      }>(
        "select id, file_name, sheet_name, state from staged_upload where id = $1 for update",
        [stagedId],
      );
      if (existing.rows.length === 0) return { kind: "not_found" as const };
      const cur = existing.rows[0];
      if (cur.state !== "pending") {
        return { kind: "already_resolved" as const, state: cur.state };
      }

      await client.query(
        `update staged_upload
         set state = $2,
             reviewed_by = $3,
             reviewed_at = now(),
             import_batch_id = $4,
             reject_reason = $5
         where id = $1`,
        [
          stagedId,
          parsed.data.decision,
          auth.user.id,
          parsed.data.import_batch_id ?? null,
          parsed.data.reject_reason ?? null,
        ],
      );

      await client.query(
        `insert into activity_log (user_id, import_batch_id, event_type, sentence)
         values ($1, $2, $3, $4)`,
        [
          auth.user.id,
          parsed.data.import_batch_id ?? null,
          parsed.data.decision === "approved"
            ? "upload_approved"
            : "upload_rejected",
          parsed.data.decision === "approved"
            ? `${auth.user.name} approved and committed staged upload "${cur.file_name}".`
            : `${auth.user.name} rejected staged upload "${cur.file_name}"${parsed.data.reject_reason ? `: ${parsed.data.reject_reason}` : "."}`,
        ],
      );

      return { kind: "ok" as const, id: stagedId, state: parsed.data.decision };
    });

    if (outcome.kind === "not_found") {
      return problems.notFound("Staged upload not found.");
    }
    if (outcome.kind === "already_resolved") {
      return problems.conflict(
        `Staged upload is already ${outcome.state}.`,
        "already_resolved",
      );
    }

    return jsonResponse(
      request,
      { id: outcome.id, state: outcome.state },
      { cacheClass: "N" },
    );
  } catch {
    return problems.internal("Failed to resolve staged upload.");
  }
}
