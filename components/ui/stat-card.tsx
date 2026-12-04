"use client";

import type { ReactNode } from "react";
import Link from "next/link";

export interface StatCardProps {
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: ReactNode;
  href?: string;
  onClick?: () => void;
  highlight?: "default" | "warning" | "success" | "info";
}

export function StatCard({
  label,
  value,
  sublabel,
  icon,
  href,
  onClick,
  highlight = "default",
}: StatCardProps) {
  const iconTone =
    highlight === "warning"
      ? "bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]"
      : highlight === "success"
        ? "bg-[var(--status-success-bg)] text-[var(--status-success-fg)]"
        : highlight === "info"
          ? "bg-[var(--status-info-bg)] text-[var(--status-info-fg)]"
          : "bg-[var(--surface-secondary)] text-[var(--text-secondary)]";

  const content = (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-[var(--text-secondary)]">
          {label}
        </p>
        <p className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-[var(--foreground)]">
          {typeof value === "number" ? value.toLocaleString() : value}
        </p>
        {sublabel ? (
          <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
            {sublabel}
          </p>
        ) : null}
      </div>
      {icon ? (
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${iconTone}`}
          aria-hidden="true"
        >
          {icon}
        </span>
      ) : null}
    </div>
  );

  const cardClass =
    "block w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 text-left shadow-xs transition-colors";

  if (href) {
    return (
      <Link
        href={href}
        className={`${cardClass} hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]`}
      >
        {content}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${cardClass} cursor-pointer hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]`}
      >
        {content}
      </button>
    );
  }

  return <div className={cardClass}>{content}</div>;
}
