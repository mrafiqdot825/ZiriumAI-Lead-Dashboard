import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { formatCsvRow } from "@/lib/csv/export";
import { getPool } from "@/lib/db/pool";
import { CACHE_CONTROL_HEADERS } from "@/lib/http/cache";
import { parseQuery } from "@/lib/http/problem";

const exportQuerySchema = z.object({
  user: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .optional(),
  lead: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .optional(),
  type: z.string().trim().min(1).max(80).optional(),
  batch: z
    .string()
    .regex(/^\d+$/)
    .transform((v) => Number(v))
    .optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

interface ExportActivityRow {
  id: string | number;
  at: Date;
  user_name: string | null;
  lead_id: string | number | null;
  lead_display_name: string | null;
  import_batch_id: string | number | null;
  event_type: string;
  field: string | null;
  sentence: string;
}

const BATCH_SIZE = 500;
const MAX_ROWS = 50_000;

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const parsed = parseQuery(request, exportQuerySchema);
  if (!parsed.ok) return parsed.response;

  const q = parsed.data;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const client = await getPool().connect();
      try {
        await client.query("begin read only");
        await client.query("select set_config('statement_timeout', '30000', true)");

        controller.enqueue(
          encoder.encode(
            formatCsvRow([
              "id",
              "timestamp_utc",
              "actor",
              "event_type",
              "lead_id",
              "lead_name",
              "import_batch_id",
              "field",
              "sentence",
            ]),
          ),
        );

        let lastAt: string | null = null;
        let lastId: number | null = null;
        let exported = 0;

        while (exported < MAX_ROWS) {
          const conditions: string[] = [];
          const values: unknown[] = [];
          const push = (v: unknown) => {
            values.push(v);
            return `$${values.length}`;
          };

          if (q.user !== undefined) conditions.push(`a.user_id = ${push(q.user)}`);
          if (q.lead !== undefined) conditions.push(`a.lead_id = ${push(q.lead)}`);
          if (q.type) conditions.push(`a.event_type = ${push(q.type)}`);
          if (q.batch !== undefined) {
            conditions.push(`a.import_batch_id = ${push(q.batch)}`);
          }
          if (q.from) {
            conditions.push(`a.at >= ${push(`${q.from}T00:00:00Z`)}::timestamptz`);
          }
          if (q.to) {
            conditions.push(
              `a.at <= ${push(`${q.to}T23:59:59.999Z`)}::timestamptz`,
            );
          }
          if (lastAt !== null && lastId !== null) {
            const cAt = push(lastAt);
            const cId = push(lastId);
            conditions.push(
              `(a.at < ${cAt}::timestamptz or (a.at = ${cAt}::timestamptz and a.id < ${cId}))`,
            );
          }

          const whereSql =
            conditions.length > 0 ? `where ${conditions.join(" and ")}` : "";
          const limitParam = push(Math.min(BATCH_SIZE, MAX_ROWS - exported));

          const batchRes: { rows: ExportActivityRow[] } =
            await client.query<ExportActivityRow>(
              `select
                 a.id,
                 a.at,
                 u.name as user_name,
                 a.lead_id,
                 l.display_name as lead_display_name,
                 a.import_batch_id,
                 a.event_type,
                 a.field,
                 a.sentence
               from activity_log a
               left join app_user u on u.id = a.user_id
               left join lead l on l.id = a.lead_id
               ${whereSql}
               order by a.at desc, a.id desc
               limit ${limitParam}`,
              values,
            );

          if (batchRes.rows.length === 0) break;

          for (const row of batchRes.rows) {
            controller.enqueue(
              encoder.encode(
                formatCsvRow([
                  row.id,
                  row.at.toISOString(),
                  row.user_name ?? "System",
                  row.event_type,
                  row.lead_id ?? "",
                  row.lead_display_name ?? "",
                  row.import_batch_id ?? "",
                  row.field ?? "",
                  row.sentence,
                ]),
              ),
            );
          }

          exported += batchRes.rows.length;
          const tail = batchRes.rows[batchRes.rows.length - 1];
          lastAt = tail.at.toISOString();
          lastId = Number(tail.id);

          if (batchRes.rows.length < BATCH_SIZE) break;
        }

        await client.query("commit");
        controller.close();
      } catch (err) {
        try {
          await client.query("rollback");
        } catch {
          // ignore rollback errors
        }
        controller.error(err);
      } finally {
        client.release();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="activity-log.csv"',
      "Cache-Control": CACHE_CONTROL_HEADERS.N,
    },
  });
}
