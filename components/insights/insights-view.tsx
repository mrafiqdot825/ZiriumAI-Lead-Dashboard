"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  FileBarChart2,
  History,
  PieChart,
  UserCircle2,
} from "lucide-react";
import { ActivityLogView } from "@/components/activity/activity-log-view";
import {
  ActivityBarChart,
  pickChartColor,
  RadialProgressRing,
  StatusDonutChart,
} from "@/components/dashboard/dashboard-charts";
import { ReportsView } from "@/components/reports/reports-view";
import {
  CardGridSkeleton,
  EmptyState,
  ErrorState,
  PageHeader,
  StatusBadge,
  UnderlineTabs,
} from "@/components/ui";
import {
  useAccountToday,
  useBootstrap,
  useReports,
  useSidebarCounts,
} from "@/lib/api/queries";
import type { BootstrapAccount } from "@/lib/api/types";

export type InsightsTab = "overview" | "reports" | "activity";

function AccountCapacityCard({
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

  const href =
    account.platform === "linkedin"
      ? `/linkedin/${account.id}`
      : `/accounts/${account.id}`;

  return (
    <Link
      href={href}
      className={`block rounded-xl border bg-[var(--surface)] p-4 shadow-xs transition-colors hover:border-[var(--border-strong)] ${
        limitReached
          ? "border-[var(--status-danger-border)]"
          : "border-[var(--border)]"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary)]">
            <UserCircle2 className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-[var(--foreground)]">
              {account.name}
            </h3>
            <p className="text-xs capitalize text-[var(--text-secondary)]">
              {account.platform} · {leadCount.toLocaleString()} leads
            </p>
          </div>
        </div>
        {limitReached ? (
          <StatusBadge label="Limit reached" tone="danger" />
        ) : (
          <StatusBadge label="Active" tone="success" />
        )}
      </div>

      {isLoading ? (
        <div className="mt-4 flex justify-around py-2">
          <div className="h-16 w-16 animate-pulse rounded-full bg-[var(--surface-secondary)]" />
          <div className="h-16 w-16 animate-pulse rounded-full bg-[var(--surface-secondary)]" />
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-3">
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
    </Link>
  );
}

function InsightsOverviewTab() {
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
  } = useSidebarCounts();
  const { data: reports, isLoading: reportsLoading } = useReports({
    granularity,
  });

  if (bootstrapError || countsError) {
    return (
      <ErrorState
        message={(bootstrapError ?? countsError)?.message ?? "Failed to load insights."}
        onRetry={() => {
          void refetchBootstrap();
          void refetchCounts();
        }}
      />
    );
  }

  if (bootstrapLoading || countsLoading) {
    return <CardGridSkeleton count={3} />;
  }

  const statuses = bootstrap?.statuses ?? [];
  const accounts = bootstrap?.accounts ?? [];
  const totalLeads = counts?.total_leads ?? 0;

  const statusBreakdown = statuses
    .map((st, idx) => ({
      id: st.id,
      label: st.label,
      value: counts?.by_status[String(st.id)] ?? 0,
      color: pickChartColor(idx, st.color),
    }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value);

  const activityRows = (reports?.activity ?? []).slice(-14);

  return (
    <div className="space-y-6">
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Status Donut */}
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                <PieChart className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                Lead Status Distribution
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Current breakdown across {totalLeads.toLocaleString()} active leads
              </p>
            </div>
          </div>
          {statusBreakdown.length === 0 ? (
            <EmptyState
              title="No leads yet"
              description="Import or add leads to see status distribution."
              className="py-8"
            />
          ) : (
            <StatusDonutChart
              segments={statusBreakdown}
              total={totalLeads}
            />
          )}
        </section>

        {/* 14-day Outreach Trend */}
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                <BarChart3 className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                Outreach Trend (14 periods)
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Messages sent, replies received, and meetings booked
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] p-0.5 text-xs">
              {(["daily", "weekly"] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGranularity(g)}
                  className={`cursor-pointer rounded-md px-2.5 py-1 font-medium capitalize transition-colors ${
                    granularity === g
                      ? "bg-[var(--surface)] text-[var(--foreground)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          {reportsLoading ? (
            <div className="h-48 animate-pulse rounded-lg bg-[var(--surface-secondary)]" />
          ) : activityRows.length === 0 ? (
            <EmptyState
              title="No outreach activity yet"
              description="Logged outreach, replies, and meetings will appear here."
              className="py-8"
            />
          ) : (
            <ActivityBarChart rows={activityRows} />
          )}
        </section>
      </div>

      {/* Account Capacity Rings */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              Account Capacity
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Daily and weekly outreach quota usage across active accounts
            </p>
          </div>
          <Link
            href="/accounts"
            className="text-xs font-medium text-[var(--primary)] hover:underline"
          >
            Manage accounts
          </Link>
        </div>

        {accounts.length === 0 ? (
          <EmptyState
            icon={<AlertTriangle className="h-5 w-5" />}
            title="No outreach accounts configured"
            description="Add an account in Accounts to track daily and weekly outreach capacity."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {accounts.map((acc) => (
              <AccountCapacityCard
                key={acc.id}
                account={acc}
                leadCount={counts?.by_account[String(acc.id)] ?? 0}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function InsightsView({
  initialTab = "overview",
}: {
  initialTab?: InsightsTab;
}) {
  const [tab, setTab] = useState<InsightsTab>(initialTab);

  return (
    <div className="w-full space-y-5">
      <PageHeader
        title="Insights"
        description="Track pipeline health, conversion funnels, account quotas, and team audit history."
      />

      <UnderlineTabs
        ariaLabel="Insights sections"
        value={tab}
        onChange={setTab}
        options={[
          {
            value: "overview",
            label: "Overview",
            icon: <CheckCircle2 className="h-4 w-4" aria-hidden="true" />,
          },
          {
            value: "reports",
            label: "Reports",
            icon: <FileBarChart2 className="h-4 w-4" aria-hidden="true" />,
          },
          {
            value: "activity",
            label: "Activity Log",
            icon: <History className="h-4 w-4" aria-hidden="true" />,
          },
        ]}
      />

      {tab === "overview" ? <InsightsOverviewTab /> : null}
      {tab === "reports" ? <ReportsView /> : null}
      {tab === "activity" ? <ActivityLogView /> : null}
    </div>
  );
}
