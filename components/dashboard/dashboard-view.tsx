"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  FileEdit,
  FolderOpen,
  Inbox,
  PieChart,
  RefreshCw,
  Upload,
  UserCircle2,
  Users,
  Video,
} from "lucide-react";
import {
  ActivityBarChart,
  pickChartColor,
  RadialProgressRing,
  StatusDonutChart,
} from "@/components/dashboard/dashboard-charts";
import {
  useAccountToday,
  useBootstrap,
  useReports,
  useSidebarCounts,
} from "@/lib/api/queries";
import type { BootstrapAccount } from "@/lib/api/types";

function AccountLimitCard({
  account,
  leadCount,
}: {
  account: BootstrapAccount;
  leadCount: number;
}) {
  const { data: today, isLoading } = useAccountToday(account.id);

  const dailyUsed = today?.daily_used ?? 0;
  const dailyLimit = today?.daily_limit ?? account.daily_request_limit;
  const weeklyUsed = today?.weekly_used ?? 0;
  const weeklyLimit = today?.weekly_limit ?? account.weekly_request_limit;
  const limitReached = today?.limit_reached ?? false;

  return (
    <div
      className={
        limitReached
          ? "rounded-xl border border-red-300 bg-white p-4 shadow-xs transition hover:shadow-sm"
          : "rounded-xl border border-[var(--border)] bg-white p-4 shadow-xs transition hover:border-brand-cyan/50 hover:shadow-sm"
      }
    >
      <div className="flex items-start justify-between gap-2">
        <Link
          href={`/accounts/${account.id}`}
          className="flex min-w-0 items-center gap-2.5 group"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-cyan/10 text-brand-cyan-deep group-hover:bg-brand-cyan group-hover:text-white transition-colors">
            <UserCircle2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-foreground group-hover:text-brand-cyan-deep">
              {account.name}
            </h3>
            <p className="text-xs capitalize text-[var(--text-secondary)]">
              {account.platform} · {leadCount.toLocaleString()} leads
            </p>
          </div>
        </Link>

        {limitReached ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            Limit reached
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Active
          </span>
        )}
      </div>

      {isLoading ? (
        <div className="mt-4 flex justify-around py-2">
          <div className="h-16 w-16 animate-pulse rounded-full bg-slate-100" />
          <div className="h-16 w-16 animate-pulse rounded-full bg-slate-100" />
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[var(--border)]/60 pt-3">
          <RadialProgressRing
            value={dailyUsed}
            max={dailyLimit}
            label="Today"
            tone="cyan"
          />
          <RadialProgressRing
            value={weeklyUsed}
            max={weeklyLimit}
            label="This Week"
            tone="blue"
          />
        </div>
      )}
    </div>
  );
}

export function DashboardView() {
  const [granularity, setGranularity] = useState<"daily" | "weekly">("daily");

  const {
    data: bootstrap,
    isLoading: bootstrapLoading,
    error: bootstrapError,
    refetch: refetchBootstrap,
  } = useBootstrap();
  const {
    data: counts,
    isLoading: countsLoading,
    error: countsError,
    refetch: refetchCounts,
    isFetching: countsFetching,
  } = useSidebarCounts();
  const {
    data: reports,
    isLoading: reportsLoading,
    refetch: refetchReports,
  } = useReports({ granularity });

  const isLoading = bootstrapLoading || countsLoading;
  const error = bootstrapError ?? countsError;

  const statuses = bootstrap?.statuses ?? [];
  const accounts = bootstrap?.accounts ?? [];
  const sourceLists = bootstrap?.source_lists ?? [];
  const totalLeads = counts?.total_leads ?? 0;

  const repliedCount = statuses
    .filter((s) => s.code === "replied")
    .reduce((sum, s) => sum + (counts?.by_status[String(s.id)] ?? 0), 0);

  const meetingsCount = statuses
    .filter((s) =>
      ["meeting_agreed", "meeting_done", "proposal_sent", "won"].includes(s.code),
    )
    .reduce((sum, s) => sum + (counts?.by_status[String(s.id)] ?? 0), 0);

  const reviewTotal =
    (counts?.open_duplicates ?? 0) + (counts?.needs_review_leads ?? 0);

  const kpis = [
    {
      label: "Total Leads",
      value: totalLeads,
      sub: `${sourceLists.length} active list${sourceLists.length === 1 ? "" : "s"}`,
      href: "/leads",
      icon: Users,
      accent: "bg-brand-cyan/10 text-brand-cyan-deep",
      bar: "bg-brand-cyan",
    },
    {
      label: "Replies Waiting",
      value: repliedCount,
      sub:
        totalLeads > 0
          ? `${Math.round((repliedCount / totalLeads) * 1000) / 10}% of register`
          : "Inbox queue",
      href: "/inbox",
      icon: Inbox,
      accent: repliedCount > 0 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600",
      bar: repliedCount > 0 ? "bg-amber-400" : "bg-slate-200",
    },
    {
      label: "Follow-ups Due",
      value: counts?.follow_ups_due ?? 0,
      sub: "Due today or overdue",
      href: "/follow-ups",
      icon: CalendarClock,
      accent:
        (counts?.follow_ups_due ?? 0) > 0
          ? "bg-amber-100 text-amber-800"
          : "bg-slate-100 text-slate-600",
      bar: (counts?.follow_ups_due ?? 0) > 0 ? "bg-amber-400" : "bg-slate-200",
    },
    {
      label: "Drafts Ready",
      value: counts?.drafts_due_today ?? 0,
      sub: "Ready to copy & send",
      href: "/drafts",
      icon: FileEdit,
      accent: "bg-sky-100 text-sky-800",
      bar: "bg-brand-blue",
    },
    {
      label: "Meetings & Won",
      value: meetingsCount,
      sub:
        totalLeads > 0
          ? `${Math.round((meetingsCount / totalLeads) * 1000) / 10}% pipeline`
          : "Pipeline stages",
      href: "/meetings",
      icon: Video,
      accent: "bg-emerald-100 text-emerald-800",
      bar: "bg-emerald-500",
    },
    {
      label: "Needs Review",
      value: reviewTotal,
      sub: `${counts?.open_duplicates ?? 0} dupes · ${counts?.needs_review_leads ?? 0} flagged`,
      href: "/review",
      icon: AlertTriangle,
      accent: reviewTotal > 0 ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-600",
      bar: reviewTotal > 0 ? "bg-rose-500" : "bg-slate-200",
    },
  ];

  const donutSegments = statuses.map((s, idx) => ({
    id: s.id,
    label: s.label,
    value: counts?.by_status[String(s.id)] ?? 0,
    color: pickChartColor(idx, s.color),
    href: `/leads?status=${s.id}`,
  }));

  const maxStatusCount = Math.max(
    1,
    ...statuses.map((s) => counts?.by_status[String(s.id)] ?? 0),
  );
  const maxListCount = Math.max(
    1,
    ...sourceLists.map((l) => counts?.by_source_list[String(l.id)] ?? 0),
  );

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-red-200 bg-white p-6 text-sm text-red-700 shadow-xs"
      >
        <p className="font-semibold">Unable to load dashboard data</p>
        <p className="mt-1 text-red-600">{error.message}</p>
        <button
          type="button"
          onClick={() => {
            void refetchBootstrap();
            void refetchCounts();
            void refetchReports();
          }}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-brand-cyan px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-cyan-deep"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-full w-full flex-1 flex-col gap-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Executive Overview
          </h1>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            Live lead distribution, outreach trends, and account limits
            {counts?.timezone ? ` (${counts.timezone})` : ""}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/leads"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3.5 text-xs font-semibold text-foreground shadow-xs transition hover:bg-[var(--surface-secondary)]"
          >
            <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Open Register
          </Link>
          <Link
            href="/upload"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-cyan px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-cyan-deep"
          >
            <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Import Leads
          </Link>
          <button
            type="button"
            onClick={() => {
              void refetchCounts();
              void refetchReports();
            }}
            disabled={countsFetching}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3.5 text-xs font-semibold text-foreground shadow-xs transition hover:bg-[var(--surface-secondary)] disabled:opacity-60"
          >
            <RefreshCw
              className={countsFetching ? "h-3.5 w-3.5 shrink-0 animate-spin" : "h-3.5 w-3.5 shrink-0"}
              aria-hidden="true"
            />
            Refresh
          </button>
        </div>
      </div>

      {/* Clickable KPI Row */}
      <section aria-label="Key metrics" className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Link
              key={kpi.label}
              href={kpi.href}
              className="group relative overflow-hidden rounded-xl border border-[var(--border)] bg-white p-4 shadow-xs transition hover:-translate-y-0.5 hover:border-brand-cyan/60 hover:shadow-sm"
            >
              <span className={`absolute inset-x-0 top-0 h-1 ${kpi.bar}`} />
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  {kpi.label}
                </span>
                <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${kpi.accent}`}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              {isLoading ? (
                <div className="mt-3 h-7 w-16 animate-pulse rounded bg-slate-100" />
              ) : (
                <>
                  <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">
                    {kpi.value.toLocaleString()}
                  </p>
                  <p className="mt-0.5 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                    <span className="truncate">{kpi.sub}</span>
                    <ArrowUpRight className="h-3 w-3 shrink-0 opacity-0 transition group-hover:opacity-100 text-brand-cyan-deep" />
                  </p>
                </>
              )}
            </Link>
          );
        })}
      </section>

      {/* Primary Charts Row: Donut (Circle) Chart + Outreach Activity Bar Chart */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section
          aria-label="Lead distribution circle chart"
          className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs lg:col-span-5"
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                <PieChart className="h-4 w-4 text-brand-cyan" aria-hidden="true" />
                Lead Distribution
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Hover a slice or legend item to inspect status share
              </p>
            </div>
            <Link
              href="/leads"
              className="text-xs font-medium text-brand-cyan-deep hover:underline"
            >
              View all
            </Link>
          </div>

          <StatusDonutChart
            segments={donutSegments}
            total={totalLeads}
            loading={isLoading}
          />
        </section>

        <section
          aria-label="Outreach activity chart"
          className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs lg:col-span-7"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                <BarChart3 className="h-4 w-4 text-brand-cyan" aria-hidden="true" />
                Outreach Activity Trend
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Requests, messages, replies, and meetings over the last 30 days
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)]/50 p-0.5 text-xs">
                {(["daily", "weekly"] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGranularity(g)}
                    className={`rounded-md px-2.5 py-1 font-medium capitalize transition ${
                      granularity === g
                        ? "bg-brand-cyan text-white shadow-2xs"
                        : "text-[var(--text-secondary)] hover:text-foreground"
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
              <Link
                href="/reports"
                className="text-xs font-medium text-brand-cyan-deep hover:underline"
              >
                Full reports
              </Link>
            </div>
          </div>

          <ActivityBarChart
            rows={reports?.activity ?? []}
            loading={reportsLoading}
          />
        </section>
      </div>

      {/* Outreach Accounts with Circular Radial Progress Gauges */}
      <section aria-label="Account daily and weekly limits" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-foreground">
            Outreach Accounts &amp; Limit Gauges
          </h2>
          <span className="text-xs text-[var(--text-secondary)]">
            {accounts.length} active {accounts.length === 1 ? "account" : "accounts"}
          </span>
        </div>

        {isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-44 animate-pulse rounded-xl border border-[var(--border)] bg-white"
              />
            ))}
          </div>
        ) : accounts.length > 0 ? (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-4">
            {accounts.map((account) => (
              <AccountLimitCard
                key={account.id}
                account={account}
                leadCount={counts?.by_account[String(account.id)] ?? 0}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[var(--border)] bg-white p-6 text-sm text-[var(--text-secondary)]">
            No outreach accounts configured yet. Add accounts in{" "}
            <Link href="/settings" className="font-semibold text-brand-cyan-deep hover:underline">
              Settings
            </Link>{" "}
            or import leads to track daily &amp; weekly limits.
          </div>
        )}
      </section>

      {/* Bottom Row: Pipeline Funnel + Source Lists */}
      <div className="grid flex-1 gap-5 lg:grid-cols-3">
        <section
          aria-label="Funnel breakdown"
          className="flex flex-col rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs lg:col-span-2"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">
              Pipeline Funnel by Status
            </h2>
            <span className="text-xs text-[var(--text-secondary)]">
              {totalLeads.toLocaleString()} total active
            </span>
          </div>

          {isLoading ? (
            <div className="mt-4 space-y-3">
              {[1, 2, 3, 4, 5].map((n) => (
                <div key={n} className="h-6 animate-pulse rounded bg-slate-100" />
              ))}
            </div>
          ) : statuses.length > 0 ? (
            <div className="mt-4 space-y-2.5">
              {statuses.map((status, idx) => {
                const cnt = counts?.by_status[String(status.id)] ?? 0;
                const widthPct =
                  cnt > 0 ? Math.max(3, Math.round((cnt / maxStatusCount) * 100)) : 0;
                const sharePct =
                  totalLeads > 0 ? Math.round((cnt / totalLeads) * 1000) / 10 : 0;
                const color = pickChartColor(idx, status.color);
                return (
                  <Link
                    key={status.id}
                    href={`/leads?status=${status.id}`}
                    className="block space-y-1 rounded-lg p-1.5 -mx-1.5 transition hover:bg-[var(--surface-secondary)]/50"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-medium text-foreground">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        {status.label}
                      </span>
                      <span className="tabular-nums text-[var(--text-secondary)]">
                        <strong className="text-foreground">{cnt.toLocaleString()}</strong>{" "}
                        <span className="text-[11px]">({sharePct}%)</span>
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-secondary)]">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: color,
                        }}
                      />
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <p className="mt-4 text-sm text-[var(--text-secondary)]">
              No statuses configured yet.
            </p>
          )}
        </section>

        <section
          aria-label="Source lists"
          className="flex flex-col rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">Source Lists</h2>
            <span className="text-xs text-[var(--text-secondary)]">
              {sourceLists.length}
            </span>
          </div>

          {isLoading ? (
            <div className="mt-4 space-y-2">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-9 animate-pulse rounded bg-slate-100" />
              ))}
            </div>
          ) : sourceLists.length > 0 ? (
            <ul className="mt-4 space-y-2.5">
              {sourceLists.map((list) => {
                const cnt = counts?.by_source_list[String(list.id)] ?? 0;
                const widthPct =
                  cnt > 0 ? Math.max(4, Math.round((cnt / maxListCount) * 100)) : 0;
                return (
                  <li key={list.id}>
                    <Link
                      href={`/lists/${list.id}`}
                      className="block rounded-lg border border-[var(--border)]/70 p-3 transition hover:border-brand-cyan/60 hover:bg-[var(--surface-secondary)]/40"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex min-w-0 items-center gap-2 font-medium text-foreground">
                          <FolderOpen
                            className="h-4 w-4 shrink-0 text-brand-cyan"
                            aria-hidden="true"
                          />
                          <span className="truncate">{list.name}</span>
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums text-foreground">
                          {cnt.toLocaleString()}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-secondary)]">
                        <div
                          className="h-full rounded-full bg-brand-cyan transition-all duration-300"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-[var(--text-secondary)]">
              No source lists yet.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
