"use client";

import { useState } from "react";
import { BarChart3, Calendar, Download, FolderOpen, History, Users } from "lucide-react";
import { useReports } from "@/lib/api/queries";
import type { FunnelReportRow } from "@/lib/api/types";

type ReportSection = "activity" | "funnel_account" | "funnel_list" | "legacy";

function defaultRange() {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const fromDate = new Date(now);
  fromDate.setDate(fromDate.getDate() - 30);
  return { from: fromDate.toISOString().slice(0, 10), to };
}

function FunnelTable({
  label,
  rows,
}: {
  label: string;
  rows: FunnelReportRow[];
}) {
  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
        No {label.toLowerCase()} funnel data yet.
      </div>
    );
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-[var(--border)] bg-[var(--surface-secondary)] text-xs uppercase text-[var(--text-secondary)]">
          <tr>
            <th className="px-4 py-2.5">{label}</th>
            <th className="px-4 py-2.5 text-right">Total Leads</th>
            <th className="px-4 py-2.5 text-right">Contacted</th>
            <th className="px-4 py-2.5 text-right">Replied</th>
            <th className="px-4 py-2.5 text-right">Meeting</th>
            <th className="px-4 py-2.5 text-right">Won</th>
            <th className="px-4 py-2.5 text-right">Reply %</th>
            <th className="px-4 py-2.5 text-right">Meeting %</th>
            <th className="px-4 py-2.5 text-right">Win %</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {rows.map((r) => (
            <tr key={r.group_id} className="hover:bg-[var(--surface-secondary)]/40">
              <td className="px-4 py-2.5 font-medium text-foreground">
                {r.group_name}
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums">
                {r.total_leads}
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums">
                {r.contacted}
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums">
                {r.replied}
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums">
                {r.meeting}
              </td>
              <td className="px-4 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">
                {r.won}
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums">
                {r.reply_rate_pct}%
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums">
                {r.meeting_rate_pct}%
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums">
                {r.win_rate_pct}%
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ReportsView() {
  const initial = defaultRange();
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [granularity, setGranularity] = useState<"daily" | "weekly">("weekly");
  const [section, setSection] = useState<ReportSection>("activity");

  const { data, isLoading, error } = useReports({ from, to, granularity });

  const exportUrl = `/api/v1/reports/export.csv?section=${section}&from=${from}&to=${to}&granularity=${granularity}`;

  const totals = (data?.activity ?? []).reduce(
    (acc, r) => ({
      requests: acc.requests + r.requests_sent,
      messages: acc.messages + r.messages_sent,
      replies: acc.replies + r.replies,
      meetings: acc.meetings + r.meetings,
    }),
    { requests: 0, messages: 0, replies: 0, meetings: 0 },
  );

  return (
    <div className="w-full space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
            <BarChart3 className="h-6 w-6 text-brand-cyan" aria-hidden="true" />
            Reports
          </h1>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            Computed daily/weekly outreach activity, funnel conversion rates, and legacy history
            {data?.timezone ? ` (${data.timezone})` : ""}.
          </p>
        </div>

        <a
          href={exportUrl}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm font-medium text-foreground shadow-xs transition hover:bg-[var(--surface-secondary)]"
        >
          <Download className="h-4 w-4 text-brand-cyan" aria-hidden="true" />
          Export CSV
        </a>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-[var(--text-secondary)]">From</span>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border)] px-2.5 text-xs"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-[var(--text-secondary)]">To</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border)] px-2.5 text-xs"
            />
          </label>
          <div className="flex items-center gap-1 rounded-lg border border-[var(--border)] p-0.5">
            {(["daily", "weekly"] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={`h-8 rounded-md px-3 text-xs font-medium capitalize transition ${
                  granularity === g
                    ? "bg-brand-cyan text-white"
                    : "text-foreground hover:bg-[var(--surface-secondary)]"
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "activity" as const, label: "Activity", icon: Calendar },
            { id: "funnel_account" as const, label: "By Account", icon: Users },
            { id: "funnel_list" as const, label: "By List", icon: FolderOpen },
            { id: "legacy" as const, label: "Legacy History", icon: History },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSection(t.id)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition ${
                  section === t.id
                    ? "bg-brand-cyan text-white shadow-xs"
                    : "border border-[var(--border)] bg-[var(--surface)] text-foreground hover:bg-[var(--surface-secondary)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Summary KPI cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Requests Sent", value: totals.requests },
          { label: "Messages Sent", value: totals.messages },
          { label: "Replies Logged", value: totals.replies },
          { label: "Meetings Logged", value: totals.meetings },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs"
          >
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              {card.label}
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {card.value}
            </p>
          </div>
        ))}
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          {error.message}
        </div>
      ) : isLoading ? (
        <div className="h-52 animate-pulse rounded-xl bg-[var(--surface)]" />
      ) : section === "activity" ? (
        data && data.activity.length > 0 ? (
          <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border)] bg-[var(--surface-secondary)] text-xs uppercase text-[var(--text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5">
                    {granularity === "weekly" ? "Week Starting" : "Date"}
                  </th>
                  <th className="px-4 py-2.5">Account</th>
                  <th className="px-4 py-2.5 text-right">Requests</th>
                  <th className="px-4 py-2.5 text-right">Messages</th>
                  <th className="px-4 py-2.5 text-right">Replies</th>
                  <th className="px-4 py-2.5 text-right">Meetings</th>
                  <th className="px-4 py-2.5 text-right">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.activity.map((r, i) => (
                  <tr
                    key={`${r.period}-${r.account_id ?? "none"}-${i}`}
                    className="hover:bg-[var(--surface-secondary)]/40"
                  >
                    <td className="px-4 py-2.5 font-medium tabular-nums">
                      {r.period}
                    </td>
                    <td className="px-4 py-2.5">{r.account_name}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {r.requests_sent}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {r.messages_sent}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {r.replies}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {r.meetings}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {r.notes}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            No computed activity recorded in this date range.
          </div>
        )
      ) : section === "funnel_account" ? (
        <FunnelTable label="Account" rows={data?.funnel_by_account ?? []} />
      ) : section === "funnel_list" ? (
        <FunnelTable label="Source List" rows={data?.funnel_by_list ?? []} />
      ) : data && data.legacy_daily.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border)] bg-[var(--surface-secondary)] text-xs uppercase text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-2.5">Day</th>
                <th className="px-4 py-2.5">Account</th>
                <th className="px-4 py-2.5 text-right">Requests</th>
                <th className="px-4 py-2.5 text-right">Accepted / Msg</th>
                <th className="px-4 py-2.5 text-right">Replied</th>
                <th className="px-4 py-2.5 text-right">Meetings</th>
                <th className="px-4 py-2.5 text-right">Seen</th>
                <th className="px-4 py-2.5 text-right">Not Interested</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {data.legacy_daily.map((r) => (
                <tr
                  key={`${r.account_id}-${r.day}`}
                  className="hover:bg-[var(--surface-secondary)]/40"
                >
                  <td className="px-4 py-2.5 font-medium tabular-nums">
                    {r.day}
                  </td>
                  <td className="px-4 py-2.5">{r.account_name}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {r.requests_sent}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {r.accepted_or_messages_sent}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {r.replied}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {r.meetings_booked}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {r.left_on_seen}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {r.not_interested}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
          No legacy weekly/daily report rows imported yet.
        </div>
      )}
    </div>
  );
}
