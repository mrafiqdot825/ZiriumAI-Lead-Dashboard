import { connection } from "next/server";
import { z } from "zod";
import { UPLOAD_COMMIT_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { parsePositiveIntId } from "@/lib/leads/detail";
import { filterNewRowsByEmail } from "@/lib/leads/email-check";

const MAX_BATCH_ROWS = 200;

const batchSchema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())).min(1),
});

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/v1/imports/[id]/batches">,
) {
  await connection();
  const auth = await requireAuth(request, { roles: UPLOAD_COMMIT_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const { id: rawId } = await ctx.params;
  const batchId = parsePositiveIntId(rawId);
  if (!batchId) return problems.badRequest("Invalid import batch id.", "invalid_id");

  const parsed = await readJsonBody(request, batchSchema, { maxBytes: 2_500_000 });
  if (!parsed.ok) return parsed.response;

  if (parsed.data.rows.length > MAX_BATCH_ROWS) {
    return problems.payloadTooLarge(
      `Upload batch exceeds the maximum of ${MAX_BATCH_ROWS} rows.`,
      "batch_too_large",
    );
  }

  try {
    const result = await withUserTx(
      auth.user.id,
      async (client) => {
        const { newRows, skippedCount, skippedEmails } = await filterNewRowsByEmail(
          client,
          parsed.data.rows,
        );

        let batchResult: Record<string, unknown> = {
          added: 0,
          merged: 0,
          review: 0,
          replayed: 0,
          failed: 0,
        };

        if (newRows.length > 0) {
          const res = await client.query<{ result: Record<string, unknown> }>(
            `select import_apply_batch($1, $2::jsonb, $3) as result`,
            [batchId, JSON.stringify(newRows), auth.user.id],
          );
          batchResult = res.rows[0]?.result ?? batchResult;

          // Sync lead.account_id and owner_user_id from lead_channel for leads
          // uploaded into a specific account (e.g. from a LinkedIn account tab).
          await client.query(
            `update lead l
                set account_id = sub.account_id,
                    owner_user_id = coalesce(l.owner_user_id, sub.owner_user_id)
               from (
                 select distinct on (ls.lead_id)
                        ls.lead_id,
                        lc.account_id,
                        a.owner_user_id
                   from lead_source ls
                   join lead_channel lc on lc.lead_id = ls.lead_id and lc.account_id is not null
                   join account a on a.id = lc.account_id
                  where ls.import_batch_id = $1
                  order by ls.lead_id, lc.last_event_at desc nulls last, lc.channel asc
               ) sub
              where l.id = sub.lead_id
                and l.account_id is null`,
            [batchId],
          );
        }

        if (skippedCount > 0) {
          await client.query(
            `update import_batch
                set rows_skipped = rows_skipped + $2,
                    rows_total = rows_total + $2
              where id = $1`,
            [batchId, skippedCount],
          );
        }

        return {
          ...batchResult,
          skipped_existing_email: skippedCount,
          skipped_emails: skippedEmails.slice(0, 50),
        };
      },
      { timeoutMs: 30_000 },
    );

    return jsonResponse(request, result, { cacheClass: "N" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to apply import batch.";
    return problems.unprocessable(message, "import_batch_failed");
  }
}
