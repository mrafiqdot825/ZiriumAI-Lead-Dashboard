import { connection } from "next/server";
import { z } from "zod";
import { READ_ROLES } from "@/lib/auth/rbac";
import { requireAuth } from "@/lib/auth/session";
import { formatCsvRow } from "@/lib/csv/export";
import { withReadQuery } from "@/lib/db/pool";
import { CACHE_CONTROL_HEADERS } from "@/lib/http/cache";
import { parseQuery, problems } from "@/lib/http/problem";
import { fetchReports } from "@/lib/reports/query";

const exportQuerySchema = z.object({
  section: z
    .enum(["activity", "funnel_account", "funnel_list", "legacy"])
    .optional()
    .default("activity"),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  granularity: z.enum(["daily", "weekly"]).optional().default("weekly"),
});

export async function GET(request: Request) {
  await connection();
  const auth = await requireAuth(request, { roles: READ_ROLES });
  if (!auth.ok) return auth.response;

  const parsed = parseQuery(request, exportQuerySchema);
  if (!parsed.ok) return parsed.response;

  const now = new Date();
  const defaultTo = now.toISOString().slice(0, 10);
  const defaultFromDate = new Date(now);
  defaultFromDate.setUTCDate(defaultFromDate.getUTCDate() - 30);
  const from = parsed.data.from ?? defaultFromDate.toISOString().slice(0, 10);
  const to = parsed.data.to ?? defaultTo;

  if (from > to) {
    return problems.badRequest("from date must be on or before to date.");
  }

  try {
    const data = await withReadQuery((client) =>
      fetchReports(client, {
        from,
        to,
        granularity: parsed.data.granularity,
      }),
    );

    const lines: string[] = [];
    const section = parsed.data.section;

    if (section === "activity") {
      lines.push(
        formatCsvRow([
          "period",
          "account",
          "requests_sent",
          "messages_sent",
          "replies",
          "meetings",
          "notes",
        ]),
      );
      for (const row of data.activity) {
        lines.push(
          formatCsvRow([
            row.period,
            row.account_name,
            row.requests_sent,
            row.messages_sent,
            row.replies,
            row.meetings,
            row.notes,
          ]),
        );
      }
    } else if (section === "funnel_account" || section === "funnel_list") {
      const rows =
        section === "funnel_account"
          ? data.funnel_by_account
          : data.funnel_by_list;
      lines.push(
        formatCsvRow([
          section === "funnel_account" ? "account" : "source_list",
          "total_leads",
          "contacted",
          "replied",
          "meeting",
          "won",
          "reply_rate_pct",
          "meeting_rate_pct",
          "win_rate_pct",
        ]),
      );
      for (const row of rows) {
        lines.push(
          formatCsvRow([
            row.group_name,
            row.total_leads,
            row.contacted,
            row.replied,
            row.meeting,
            row.won,
            row.reply_rate_pct,
            row.meeting_rate_pct,
            row.win_rate_pct,
          ]),
        );
      }
    } else {
      lines.push(
        formatCsvRow([
          "day",
          "account",
          "requests_sent",
          "accepted_or_messages_sent",
          "meetings_booked",
          "replied",
          "left_on_seen",
          "not_interested",
          "flags",
        ]),
      );
      for (const row of data.legacy_daily) {
        lines.push(
          formatCsvRow([
            row.day,
            row.account_name,
            row.requests_sent,
            row.accepted_or_messages_sent,
            row.meetings_booked,
            row.replied,
            row.left_on_seen,
            row.not_interested,
            row.flags.join("; "),
          ]),
        );
      }
    }

    return new Response(lines.join(""), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="report-${section}.csv"`,
        "Cache-Control": CACHE_CONTROL_HEADERS.N,
      },
    });
  } catch {
    return problems.internal("Failed to export report CSV.");
  }
}
