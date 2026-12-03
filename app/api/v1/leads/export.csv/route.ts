import { connection } from "next/server";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { formatCsvRow } from "@/lib/csv/export";
import { getPool } from "@/lib/db/pool";
import { parseQuery } from "@/lib/http/problem";
import { buildLeadWhereClause, leadFilterQuerySchema } from "@/lib/leads/filters";

const CHUNK_SIZE = 1000;

interface ExportRow {
  id: string | number;
  display_name: string;
  lead_type: string;
  company_name: string | null;
  country_iso2: string | null;
  overall_status_label: string | null;
  primary_email: string | null;
  primary_phone: string | null;
  next_follow_up_on: string | Date | null;
  last_activity_at: string | Date | null;
  needs_review: boolean;
  do_not_contact: boolean;
  flags: string[] | null;
}

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) {
    return auth.response;
  }

  const parsed = parseQuery(request, leadFilterQuerySchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  const filters = parsed.data;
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
              "ID",
              "Name",
              "Type",
              "Company",
              "Country",
              "Status",
              "Primary Email",
              "Primary Phone",
              "Next Follow-up",
              "Last Activity",
              "Needs Review",
              "Do Not Contact",
              "Flags",
            ]),
          ),
        );

        let lastId: number | null = null;
        while (true) {
          const { whereSql, values } = buildLeadWhereClause(filters);
          const cursorClause: string =
            lastId !== null ? ` and l.id < $${values.length + 1}` : "";
          if (lastId !== null) {
            values.push(lastId);
          }
          values.push(CHUNK_SIZE);
          const limitParam = `$${values.length}`;

          const res: { rows: ExportRow[] } = await client.query<ExportRow>(
            `select
               l.id,
               l.display_name,
               l.lead_type,
               co.name as company_name,
               l.country_iso2,
               st.label as overall_status_label,
               l.primary_email,
               l.primary_phone,
               l.next_follow_up_on,
               l.last_activity_at,
               l.needs_review,
               l.do_not_contact,
               l.flags
             from lead l
             left join company co on co.id = l.company_id
             left join status st on st.id = l.overall_status_id
             where ${whereSql}${cursorClause}
             order by l.id desc
             limit ${limitParam}`,
            values,
          );

          if (res.rows.length === 0) {
            break;
          }

          let chunk = "";
          for (const row of res.rows) {
            const nextFu =
              row.next_follow_up_on instanceof Date
                ? row.next_follow_up_on.toISOString().slice(0, 10)
                : row.next_follow_up_on ?? "";
            const lastAct =
              row.last_activity_at instanceof Date
                ? row.last_activity_at.toISOString()
                : row.last_activity_at ?? "";

            chunk += formatCsvRow([
              row.id,
              row.display_name,
              row.lead_type,
              row.company_name ?? "",
              row.country_iso2 ?? "",
              row.overall_status_label ?? "",
              row.primary_email ?? "",
              row.primary_phone ?? "",
              nextFu,
              lastAct,
              row.needs_review ? "yes" : "no",
              row.do_not_contact ? "yes" : "no",
              (row.flags ?? []).join("; "),
            ]);
          }
          controller.enqueue(encoder.encode(chunk));

          if (res.rows.length < CHUNK_SIZE) {
            break;
          }
          lastId = Number(res.rows[res.rows.length - 1].id);
        }

        await client.query("commit");
        controller.close();
      } catch (err) {
        try {
          await client.query("rollback");
        } catch {
          // ignore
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
      "Content-Disposition": 'attachment; filename="leads-export.csv"',
      "Cache-Control": "no-store",
    },
  });
}
