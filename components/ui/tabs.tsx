"use client";

import type { ReactNode } from "react";

export interface TabOption<T extends string> {
  value: T;
  label: string;
  count?: number;
  icon?: ReactNode;
}

export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel = "View tabs",
}: {
  options: ReadonlyArray<TabOption<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-secondary)] p-1"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap ${
              active
                ? "bg-[var(--surface)] text-[var(--foreground)] shadow-xs"
                : "text-[var(--text-secondary)] hover:text-[var(--foreground)]"
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {typeof opt.count === "number" ? (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums leading-none ${
                  active
                    ? "bg-[var(--primary-soft)] text-[var(--primary)]"
                    : "bg-[var(--surface)]/70 text-[var(--text-secondary)]"
                }`}
              >
                {opt.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function UnderlineTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel = "Section tabs",
}: {
  options: ReadonlyArray<TabOption<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex flex-wrap items-center gap-1 border-b border-[var(--border)]"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`relative -mb-px inline-flex cursor-pointer items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
              active
                ? "border-[var(--primary)] text-[var(--foreground)]"
                : "border-transparent text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--foreground)]"
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {typeof opt.count === "number" ? (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums leading-none ${
                  active
                    ? "bg-[var(--primary-soft)] text-[var(--primary)]"
                    : "bg-[var(--surface-secondary)] text-[var(--text-secondary)]"
                }`}
              >
                {opt.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
