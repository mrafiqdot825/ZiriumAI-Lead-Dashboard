"use client";

import { useState } from "react";
import Link from "next/link";
import type { ActivityReportRow } from "@/lib/api/types";

export interface DonutSegment {
  id: number | string;
  label: string;
  value: number;
  color: string;
  href?: string;
}

const FALLBACK_PALETTE = [
  "#0e7fa3", // brand cyan
  "#41c6f1", // brand blue
  "#10b981", // emerald
  "#f59e0b", // amber
  "#6366f1", // indigo
  "#ec4899", // pink
  "#14b8a6", // teal
  "#8b5cf6", // violet
  "#ef4444", // red
  "#64748b", // slate
];

export function pickChartColor(index: number, explicit?: string | null): string {
  if (explicit && explicit.trim().length > 0) return explicit;
  return FALLBACK_PALETTE[index % FALLBACK_PALETTE.length];
}

/**
 * Interactive multi-segment SVG Donut (Circle) Chart with center KPI readout.
 */
export function StatusDonutChart({
  segments,
  total,
  loading,
}: {
  segments: DonutSegment[];
  total: number;
  loading?: boolean;
}) {
  const [hoveredId, setHoveredId] = useState<number | string | null>(null);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-8 sm:flex-row">
        <div className="h-44 w-44 animate-pulse rounded-full border-[18px] border-slate-100" />
        <div className="w-full max-w-xs space-y-2">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-5 animate-pulse rounded bg-slate-100" />
          ))}
        </div>
      </div>
    );
  }

  const nonZero = segments.filter((s) => s.value > 0);
  const sum = nonZero.reduce((acc, s) => acc + s.value, 0);
  const displayTotal = total > 0 ? total : sum;

  const size = 204;
  const strokeWidth = 24;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const arcs = nonZero.reduce<
    Array<DonutSegment & { fraction: number; dashLen: number; dashOffset: number; endFraction: number }>
  >((acc, seg) => {
    const startFraction = acc.length > 0 ? acc[acc.length - 1].endFraction : 0;
    const fraction = sum > 0 ? seg.value / sum : 0;
    const dashLen = Math.max(0, fraction * circumference - (nonZero.length > 1 ? 2 : 0));
    const dashOffset = -startFraction * circumference;
    acc.push({
      ...seg,
      fraction,
      dashLen,
      dashOffset,
      endFraction: startFraction + fraction,
    });
    return acc;
  }, []);

  const hovered = arcs.find((a) => a.id === hoveredId) ?? null;

  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
      {/* SVG Donut */}
      <div className="relative flex shrink-0 items-center justify-center">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          role="img"
          aria-label="Lead distribution by status donut chart"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--surface-secondary)"
            strokeWidth={strokeWidth}
          />
          {arcs.map((arc) => {
            const isHovered = hoveredId === arc.id;
            const dimmed = hoveredId !== null && !isHovered;
            return (
              <circle
                key={arc.id}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={arc.color}
                strokeWidth={isHovered ? strokeWidth + 4 : strokeWidth}
                strokeDasharray={`${arc.dashLen} ${circumference}`}
                strokeDashoffset={arc.dashOffset}
                strokeLinecap="butt"
                className="cursor-pointer transition-all duration-200"
                style={{ opacity: dimmed ? 0.35 : 1 }}
                onMouseEnter={() => setHoveredId(arc.id)}
                onMouseLeave={() => setHoveredId(null)}
              />
            );
          })}
        </svg>

        {/* Center KPI */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          {hovered ? (
            <>
              <span className="text-2xl font-bold tabular-nums text-foreground">
                {hovered.value.toLocaleString()}
              </span>
              <span className="mt-0.5 max-w-[116px] truncate text-[11px] font-semibold text-brand-cyan-deep">
                {hovered.label}
              </span>
              <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
                {Math.round(hovered.fraction * 1000) / 10}%
              </span>
            </>
          ) : (
            <>
              <span className="text-2xl font-bold tabular-nums text-foreground">
                {displayTotal.toLocaleString()}
              </span>
              <span className="mt-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                Active Leads
              </span>
            </>
          )}
        </div>
      </div>

      {/* Interactive Legend */}
      <div className="min-w-0 flex-1 w-full">
        {nonZero.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">
            No leads categorized by status yet. Import or update leads to populate this chart.
          </p>
        ) : (
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {arcs.slice(0, 10).map((arc) => {
              const pct = Math.round(arc.fraction * 1000) / 10;
              const isHovered = hoveredId === arc.id;
              const content = (
                <div
                  onMouseEnter={() => setHoveredId(arc.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition ${
                    isHovered ? "bg-[var(--surface-secondary)]" : "hover:bg-[var(--surface-secondary)]/60"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: arc.color }}
                    />
                    <span className="truncate font-medium text-foreground">
                      {arc.label}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">
                    <strong className="text-foreground">{arc.value.toLocaleString()}</strong>{" "}
                    <span className="text-[11px]">({pct}%)</span>
                  </span>
                </div>
              );

              return (
                <li key={arc.id}>
                  {arc.href ? <Link href={arc.href}>{content}</Link> : content}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * Compact SVG Circular Progress Ring for Account Daily / Weekly limits.
 */
export function RadialProgressRing({
  value,
  max,
  label,
  tone = "cyan",
}: {
  value: number;
  max: number | null;
  label: string;
  tone?: "cyan" | "blue";
}) {
  const pct = max && max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const size = 68;
  const strokeWidth = 7;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (pct / 100) * circumference;

  const strokeColor =
    pct >= 100
      ? "#ef4444"
      : pct >= 80
        ? "#f59e0b"
        : tone === "blue"
          ? "#41c6f1"
          : "#0e7fa3";

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative flex items-center justify-center">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          role="img"
          aria-label={`${label}: ${max !== null ? `${value} of ${max} (${pct}%)` : `${value} sent`}`}
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--surface-secondary)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={max !== null ? offset : circumference}
            strokeLinecap="round"
            className="transition-all duration-300"
          />
        </svg>
        <span className="absolute text-xs font-bold tabular-nums text-foreground">
          {max !== null ? `${pct}%` : value}
        </span>
      </div>
      <span className="text-[11px] font-medium text-[var(--text-secondary)]">
        {label}
      </span>
      <span className="text-[11px] font-semibold tabular-nums text-foreground">
        {max !== null ? `${value} / ${max}` : `${value} sent`}
      </span>
    </div>
  );
}

/**
 * Interactive Grouped Column Chart for Outreach Activity (Requests, Messages, Replies, Meetings).
 */
export function ActivityBarChart({
  rows,
  loading,
}: {
  rows: ActivityReportRow[];
  loading?: boolean;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (loading) {
    return (
      <div className="flex h-52 items-end gap-3 pt-6">
        {[40, 70, 55, 85, 60, 90, 45].map((h, i) => (
          <div
            key={i}
            className="flex-1 animate-pulse rounded-t-md bg-slate-100"
            style={{ height: `${h}%` }}
          />
        ))}
      </div>
    );
  }

  // Aggregate by period across accounts, oldest -> newest, up to last 10 periods
  const byPeriod = new Map<
    string,
    { period: string; requests: number; messages: number; replies: number; meetings: number }
  >();
  for (const r of rows) {
    const existing = byPeriod.get(r.period) ?? {
      period: r.period,
      requests: 0,
      messages: 0,
      replies: 0,
      meetings: 0,
    };
    existing.requests += r.requests_sent;
    existing.messages += r.messages_sent;
    existing.replies += r.replies;
    existing.meetings += r.meetings;
    byPeriod.set(r.period, existing);
  }

  const series = Array.from(byPeriod.values())
    .sort((a, b) => a.period.localeCompare(b.period))
    .slice(-10);

  if (series.length === 0) {
    return (
      <div className="flex h-52 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-secondary)]/30 p-6 text-center">
        <p className="text-sm font-medium text-foreground">No outreach activity logged yet</p>
        <p className="mt-1 max-w-sm text-xs text-[var(--text-secondary)]">
          Log messages, replies, or meetings on leads (or mark drafts sent) to see daily and weekly outreach trends here.
        </p>
      </div>
    );
  }

  const maxVal = Math.max(
    4,
    ...series.flatMap((s) => [s.requests, s.messages, s.replies, s.meetings]),
  );
  const gridTicks = [0, Math.ceil(maxVal / 2), maxVal];
  const hovered = hoveredIdx !== null ? series[hoveredIdx] ?? null : null;

  return (
    <div className="space-y-3">
      {/* Legend + hovered readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {[
            { label: "Requests", color: "#41c6f1" },
            { label: "Messages", color: "#0e7fa3" },
            { label: "Replies", color: "#10b981" },
            { label: "Meetings", color: "#f59e0b" },
          ].map((item) => (
            <span key={item.label} className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
              <span
                className="h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: item.color }}
              />
              {item.label}
            </span>
          ))}
        </div>

        {hovered ? (
          <span className="rounded-md bg-[var(--surface-secondary)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-foreground">
            {hovered.period}: {hovered.requests} req · {hovered.messages} msg ·{" "}
            {hovered.replies} rep · {hovered.meetings} mtg
          </span>
        ) : (
          <span className="text-[11px] text-[var(--text-secondary)]">
            Hover a column for breakdown
          </span>
        )}
      </div>

      {/* Chart area */}
      <div className="relative flex h-48 items-end gap-2 border-b border-[var(--border)] pb-1 pt-2">
        {/* Horizontal dashed gridlines */}
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between pb-6">
          {[...gridTicks].reverse().map((tick, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <span className="w-6 text-right text-[10px] tabular-nums text-[var(--text-secondary)]">
                {tick}
              </span>
              <div className="h-px flex-1 border-t border-dashed border-[var(--border)]/80" />
            </div>
          ))}
        </div>

        {/* Columns */}
        <div className="relative z-10 flex h-full flex-1 items-end gap-2 pl-8">
          {series.map((s, idx) => {
            const bars = [
              { key: "req", val: s.requests, color: "#41c6f1" },
              { key: "msg", val: s.messages, color: "#0e7fa3" },
              { key: "rep", val: s.replies, color: "#10b981" },
              { key: "mtg", val: s.meetings, color: "#f59e0b" },
            ];
            const isHovered = hoveredIdx === idx;
            return (
              <div
                key={s.period}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className={`flex h-full flex-1 flex-col items-center justify-end gap-1 rounded-lg px-1 pt-2 transition ${
                  isHovered ? "bg-[var(--surface-secondary)]/70" : ""
                }`}
              >
                <div className="flex h-36 w-full items-end justify-center gap-0.5">
                  {bars.map((b) => {
                    const heightPct =
                      b.val > 0 ? Math.max(6, Math.round((b.val / maxVal) * 100)) : 0;
                    return (
                      <div
                        key={b.key}
                        className="w-2.5 max-w-[14px] rounded-t-sm transition-all duration-200"
                        style={{
                          height: `${heightPct}%`,
                          backgroundColor: b.color,
                          opacity: b.val > 0 ? 1 : 0.12,
                        }}
                      />
                    );
                  })}
                </div>
                <span className="text-[10px] font-medium tabular-nums text-[var(--text-secondary)]">
                  {s.period.slice(5)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
