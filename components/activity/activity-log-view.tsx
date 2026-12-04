"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Download, Filter, History, RotateCcw } from "lucide-react";
import {
  buildActivitySearchParams,
  useActivityLog,
  useBootstrap,
  type ActivityLogFilters,
} from "@/lib/api/queries";
import type { ActivityLogItem } from "@/lib/api/types";

function formatTimestamp(iso: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function ActivityLogView() {
  const { data: bootstrap } = useBootstrap();
  const timezone = bootstrap?.timezone || "Asia/Karachi";

  const [userId, setUserId] = useState("");
  const [eventType, setEventType] = useState("");
  const [leadId, setLeadId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [olderPages, setOlderPages] = useState<ActivityLogItem[]>([]);

  const filters: ActivityLogFilters = useMemo(
    () => ({
      user: userId && /^\d+$/.test(userId) ? Number(userId) : undefined,
      type: eventType || undefined,
      lead: leadId && /^\d+$/.test(leadId) ? Number(leadId) : undefined,
      batch: batchId && /^\d+$/.test(batchId) ? Number(batchId) : undefined,
      from: fromDate || undefined,
      to: toDate || undefined,
      cursor,
      limit: 50,
    }),
    [userId, eventType, leadId, batchId, fromDate, toDate, cursor],
  );

  const { data, isLoading, isFetching, error } = useActivityLog(filters);

  const items = useMemo(() => {
    const current = data?.items ?? [];
    if (!cursor) return current;
    const seen = new Set(olderPages.map((i) => i.id));
    return [...olderPages, ...current.filter((i) => !seen.has(i.id))];
  }, [cursor, data?.items, olderPages]);

  function resetFilters() {
    setUserId("");
    setEventType("");
    setLeadId("");
    setBatchId("");
    setFromDate("");
    setToDate("");
    setCursor(undefined);
    setOlderPages([]);
  }

  function handleFilterChange(updater: () => void) {
    setCursor(undefined);
    setOlderPages([]);
    updater();
  }

  const exportQs = buildActivitySearchParams({
    ...filters,
    cursor: undefined,
    limit: undefined,
  }).toString();
  const exportHref = `/api/v1/activity/export.csv${exportQs ? `?${exportQs}` : ""}`;

  return (
    <div className="w-full space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
            <History className="h-6 w-6 text-brand-cyan" aria-hidden="true" />
            Activity Log
          </h1>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            Read-only audit feed in plain English (timestamps shown in {timezone}).
          </p>
        </div>

        <a
          href={exportHref}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm font-medium text-foreground shadow-xs transition hover:bg-[var(--surface-secondary)]"
        >
          <Download className="h-4 w-4 text-brand-cyan" aria-hidden="true" />
          Export CSV
        </a>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs">
        <div className="flex items-center gap-1.5 self-center text-xs font-semibold text-[var(--text-secondary)]">
          <Filter className="h-4 w-4" aria-hidden="true" />
          Filters
        </div>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[var(--text-secondary)]">Actor</span>
          <select
            value={userId}
            onChange={(e) => handleFilterChange(() => setUserId(e.target.value))}
            className="h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs"
          >
            <option value="">All users</option>
            {(data?.actors ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[var(--text-secondary)]">Event Type</span>
          <select
            value={eventType}
            onChange={(e) =>
              handleFilterChange(() => setEventType(e.target.value))
            }
            className="h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs"
          >
            <option value="">All events</option>
            {(data?.event_types ?? []).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[var(--text-secondary)]">Lead ID</span>
          <input
            type="text"
            inputMode="numeric"
            placeholder="e.g. 42"
            value={leadId}
            onChange={(e) => handleFilterChange(() => setLeadId(e.target.value))}
            className="h-9 w-28 rounded-lg border border-[var(--border)] px-2.5 text-xs"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[var(--text-secondary)]">Import Batch</span>
          <input
            type="text"
            inputMode="numeric"
            placeholder="Batch #"
            value={batchId}
            onChange={(e) =>
              handleFilterChange(() => setBatchId(e.target.value))
            }
            className="h-9 w-28 rounded-lg border border-[var(--border)] px-2.5 text-xs"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[var(--text-secondary)]">From</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) =>
              handleFilterChange(() => setFromDate(e.target.value))
            }
            className="h-9 rounded-lg border border-[var(--border)] px-2.5 text-xs"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[var(--text-secondary)]">To</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => handleFilterChange(() => setToDate(e.target.value))}
            className="h-9 rounded-lg border border-[var(--border)] px-2.5 text-xs"
          />
        </label>

        <button
          type="button"
          onClick={resetFilters}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-foreground hover:bg-[var(--surface-secondary)]"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          {error.message}
        </div>
      ) : isLoading && items.length === 0 ? (
        <div className="h-48 animate-pulse rounded-xl bg-[var(--surface)]" />
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
          No activity entries match your filters.
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-sm"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-foreground">{item.sentence}</p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <span className="rounded-full bg-[var(--surface-secondary)] px-2 py-0.5 font-medium text-foreground">
                    {item.event_type}
                  </span>
                  {item.user_name ? <span>by {item.user_name}</span> : null}
                  {item.lead_id ? (
                    <Link
                      href={`/leads/${item.lead_id}`}
                      className="font-medium text-brand-cyan-deep hover:underline"
                    >
                      {item.lead_display_name ?? `Lead #${item.lead_id}`}
                    </Link>
                  ) : null}
                  {item.import_batch_id ? (
                    <span>Batch #{item.import_batch_id}</span>
                  ) : null}
                </div>
              </div>
              <time
                dateTime={item.at}
                className="shrink-0 text-xs text-[var(--text-secondary)]"
              >
                {formatTimestamp(item.at, timezone)}
              </time>
            </div>
          ))}
        </div>
      )}

      {data?.next_cursor ? (
        <div className="flex justify-center">
          <button
            type="button"
            disabled={isFetching}
            onClick={() => {
              setOlderPages(items);
              setCursor(data.next_cursor ?? undefined);
            }}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-medium text-foreground hover:bg-[var(--surface-secondary)] disabled:opacity-50"
          >
            {isFetching ? "Loading…" : "Load older activity"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
