"use client";

import type { ReactNode } from "react";

export function DataTableContainer({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs ${className}`.trim()}
    >
      {children}
    </div>
  );
}

export function DataTableHeaderRow({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <thead className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface-secondary)] text-left text-xs font-medium text-[var(--text-secondary)]">
      <tr>{children}</tr>
    </thead>
  );
}
