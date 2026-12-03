"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarClock, Check, Clock, RefreshCw, SkipForward } from "lucide-react";
import { useBootstrap, useFollowUps, usePatchFollowUp } from "@/lib/api/queries";
import type { FollowUpQueueItem } from "@/lib/api/types";

function addDaysIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function FollowUpsView() {
  const { data: bootstrap } = useBootstrap();
  const canWrite = bootstrap?.user.role !== "marketing";

  const [accountFilter, setAccountFilter] = useState("");
  const { data, isLoading, error, refetch } = useFollowUps({
    account: accountFilter ? Number(accountFilter) : undefined,
  });
  const patchFollowUp = usePatchFollowUp();

  const todayIso = new Date().toISOString().slice(0, 10);
  const weekEndIso = addDaysIso(todayIso, 7);

  const grouped = useMemo(() => {
    const overdue: FollowUpQueueItem[] = [];
    const today: FollowUpQueueItem[] = [];
    const thisWeek: FollowUpQueueItem[] = [];
    const later: FollowUpQueueItem[] = [];

    for (const item of data?.items ?? []) {
      if (item.due_on < todayIso) overdue.push(item);
      else if (item.due_on === todayIso) today.push(item);
      else if (item.due_on <= weekEndIso) thisWeek.push(item);
      else later.push(item);
    }
    return { overdue, today, thisWeek, later };
  }, [data, todayIso, weekEndIso]);

  const sections = [
    { key: "overdue", title: "Overdue", items: grouped.overdue, badgeClass: "bg-red-100 text-red-800" },
    { key: "today", title: "Due Today", items: grouped.today, badgeClass: "bg-amber-100 text-amber-900" },
    { key: "week", title: "This Week", items: grouped.thisWeek, badgeClass: "bg-sky-100 text-sky-900" },
    { key: "later", title: "Later", items: grouped.later, badgeClass: "bg-slate-100 text-slate-700" },
  ];

  return (
    <div className="w-full space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Follow-ups</h1>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            Open follow-ups grouped by due date. Each lead has at most one open follow-up.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Filter by account"
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="h-9 rounded-lg border border-[var(--border)] bg-white px-3 text-xs text-foreground"
          >
            <option value="">All accounts</option>
            {(bootstrap?.accounts ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.platform})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void refetch()}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3.5 text-xs font-semibold text-foreground shadow-xs hover:bg-[var(--surface-secondary)]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-white p-5 text-sm text-red-700">
          {error.message}
        </div>
      ) : isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-white" />
      ) : (
        <div className="space-y-4">
          {sections.map((sec) => (
            <section
              key={sec.key}
              className="rounded-xl border border-[var(--border)] bg-white p-4 shadow-xs space-y-3"
            >
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <CalendarClock className="h-4 w-4 text-brand-cyan" aria-hidden="true" />
                  {sec.title}
                </h2>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${sec.badgeClass}`}>
                  {sec.items.length}
                </span>
              </div>

              {sec.items.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">Nothing in {sec.title.toLowerCase()}.</p>
              ) : (
                <ul className="divide-y divide-[var(--border)]">
                  {sec.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/leads/${item.lead_id}`}
                            className="text-sm font-semibold text-brand-cyan-deep hover:underline"
                          >
                            {item.lead_display_name}
                          </Link>
                          {item.company_name ? (
                            <span className="text-[var(--text-secondary)]">· {item.company_name}</span>
                          ) : null}
                          {item.overall_status_label ? (
                            <span className="rounded-full bg-[var(--surface-secondary)] px-2 py-0.5 font-medium text-foreground">
                              {item.overall_status_label}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-[var(--text-secondary)]">
                          Due <strong className="text-foreground">{item.due_on}</strong>
                          {item.account_name ? ` · ${item.account_name}` : ""}
                          {item.note ? ` · “${item.note}”` : ""}
                        </p>
                      </div>

                      {canWrite ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={patchFollowUp.isPending}
                            onClick={() => void patchFollowUp.mutateAsync({ id: item.id, state: "done" })}
                            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-700 px-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            Done
                          </button>
                          <button
                            type="button"
                            disabled={patchFollowUp.isPending}
                            onClick={() =>
                              void patchFollowUp.mutateAsync({
                                id: item.id,
                                snooze_to: addDaysIso(todayIso, 3),
                              })
                            }
                            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3 font-medium text-foreground hover:bg-[var(--surface-secondary)] disabled:opacity-50"
                          >
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            +3 days
                          </button>
                          <button
                            type="button"
                            disabled={patchFollowUp.isPending}
                            onClick={() => void patchFollowUp.mutateAsync({ id: item.id, state: "skipped" })}
                            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3 font-medium text-[var(--text-secondary)] hover:text-foreground disabled:opacity-50"
                          >
                            <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                            Skip
                          </button>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
