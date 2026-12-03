import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES, UPLOAD_SUBMIT_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { withReadQuery, withUserTx } from "@/lib/db/pool";
import { jsonResponse } from "@/lib/http/cache";
import { problems, readJsonBody } from "@/lib/http/problem";

const createStagedSchema = z.object({
  source_list_name: z.string().trim().min(1).max(160),
  file_name: z.string().trim().min(1).max(260),
  file_sha256: z.string().regex(/^[0-9a-f]{64}$/),
  sheet_name: z.string().max(160).optional().default(""),
  mapping_id: z.string().max(120).nullable().optional(),
  mode: z.enum(["initial", "daily", "manual"]).optional().default("daily"),
});

interface StagedRow {
  id: string | number;
  submitted_by: string | number;
  submitter_name: string | null;
  reviewed_by: string | number | null;
  reviewer_name: string | null;
  source_list_name: string;
  file_name: string;
  file_sha256: string;
  sheet_name: string;
  mapping_id: string | null;
  mode: "initial" | "daily" | "manual";
  rows_total: number;
  state: "pending" | "approved" | "rejected";
  reject_reason: string | null;
  import_batch_id: string | number | null;
  created_at: Date;
  reviewed_at: Date | null;
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  try {
    const items = await withReadQuery(async (client) => {
      const isAdmin = auth.user.role === "admin";
      const res = isAdmin
        ? await client.query<StagedRow>(
            `select
               su.*,
               u1.name as submitter_name,
               u2.name as reviewer_name
             from staged_upload su
             left join app_user u1 on u1.id = su.submitted_by
             left join app_user u2 on u2.id = su.reviewed_by
             order by
               case when su.state = 'pending' then 0 else 1 end,
               su.created_at desc
             limit 50`,
          )
        : await client.query<StagedRow>(
            `select
               su.*,
               u1.name as submitter_name,
               u2.name as reviewer_name
             from staged_upload su
             left join app_user u1 on u1.id = su.submitted_by
             left join app_user u2 on u2.id = su.reviewed_by
             where su.submitted_by = $1
             order by su.created_at desc
             limit 50`,
            [auth.user.id],
          );

      return res.rows.map((r) => ({
        id: Number(r.id),
        submitted_by: Number(r.submitted_by),
        submitter_name: r.submitter_name ?? `User #${r.submitted_by}`,
        reviewed_by: r.reviewed_by !== null ? Number(r.reviewed_by) : null,
        reviewer_name: r.reviewer_name,
        source_list_name: r.source_list_name,
        file_name: r.file_name,
        file_sha256: r.file_sha256,
        sheet_name: r.sheet_name,
        mapping_id: r.mapping_id,
        mode: r.mode,
        rows_total: r.rows_total,
        state: r.state,
        reject_reason: r.reject_reason,
        import_batch_id:
          r.import_batch_id !== null ? Number(r.import_batch_id) : null,
        created_at: r.created_at.toISOString(),
        reviewed_at: r.reviewed_at ? r.reviewed_at.toISOString() : null,
      }));
    });

    return jsonResponse(request, { items }, { cacheClass: "N" });
  } catch {
    return problems.internal("Failed to load staged uploads.");
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth(request, {
    roles: UPLOAD_SUBMIT_ROLES,
    isWrite: true,
  });
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(request, createStagedSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const created = await withUserTx(auth.user.id, async (client) => {
      const ins = await client.query<{
        id: string | number;
        created_at: Date;
      }>(
        `insert into staged_upload
           (submitted_by, source_list_name, file_name, file_sha256, sheet_name, mapping_id, mode, state)
         values ($1, $2, $3, $4, $5, $6, $7, 'pending')
         returning id, created_at`,
        [
          auth.user.id,
          parsed.data.source_list_name,
          parsed.data.file_name,
          parsed.data.file_sha256,
          parsed.data.sheet_name,
          parsed.data.mapping_id ?? null,
          parsed.data.mode,
        ],
      );
      const id = Number(ins.rows[0].id);

      await client.query(
        `insert into activity_log (user_id, event_type, sentence)
         values ($1, 'upload_submitted', $2)`,
        [
          auth.user.id,
          `${auth.user.name} submitted "${parsed.data.file_name}"${parsed.data.sheet_name ? ` (${parsed.data.sheet_name})` : ""} for admin upload review.`,
        ],
      );

      return {
        id,
        state: "pending" as const,
        created_at: ins.rows[0].created_at.toISOString(),
      };
    });

    return jsonResponse(request, created, { cacheClass: "N", status: 201 });
  } catch {
    return problems.internal("Failed to create staged upload.");
  }
}
