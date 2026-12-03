import { connection } from "next/server";
import { z } from "zod";
import { UPLOAD_COMMIT_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withRollbackTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";
import { filterNewRowsByEmail } from "@/lib/leads/email-check";

const MAX_BATCH_ROWS = 200;

const dryRunSchema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())).min(1),
});

export async function POST(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: UPLOAD_COMMIT_ROLES, isWrite: true });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, dryRunSchema, { maxBytes: 2_500_000 });
  if (!parsed.ok) return parsed.response;

  if (parsed.data.rows.length > MAX_BATCH_ROWS) {
    return problems.payloadTooLarge(
      `Dry-run batch exceeds the maximum of ${MAX_BATCH_ROWS} rows.`,
      "batch_too_large",
    );
  }

  try {
    const result = await withRollbackTx(
      auth.user.id,
      async (client) => {
        const { newRows, skippedCount, skippedEmails } = await filterNewRowsByEmail(
          client,
          parsed.data.rows,
        );

        let dryRunResult: Record<string, unknown> = {
          added: 0,
          merged: 0,
          review: 0,
          replayed: 0,
          failed: 0,
          errors: [],
        };

        if (newRows.length > 0) {
          const res = await client.query<{ result: Record<string, unknown> }>(
            `select import_dry_run($1::jsonb, $2) as result`,
            [JSON.stringify(newRows), auth.user.id],
          );
          dryRunResult = res.rows[0]?.result ?? dryRunResult;
        }

        return {
          ...dryRunResult,
          skipped_existing_email: skippedCount,
          skipped_emails: skippedEmails.slice(0, 50),
        };
      },
      { timeoutMs: 30_000 },
    );

    return jsonResponse(request, result, { cacheClass: "N" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Dry-run preview failed.";
    return problems.unprocessable(message, "dry_run_failed");
  }
}
