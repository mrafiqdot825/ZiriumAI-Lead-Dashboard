export default function AppWorkspaceLoading() {
  return (
    <div
      className="w-full space-y-6 p-4 sm:p-6"
      role="status"
      aria-live="polite"
      aria-label="Loading page content"
    >
      {/* Header skeleton */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-52 animate-pulse rounded-lg bg-[var(--surface-secondary)]" />
          <div className="h-4 w-80 max-w-full animate-pulse rounded-md bg-[var(--surface-secondary)]/80" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-9 w-28 animate-pulse rounded-lg bg-[var(--surface-secondary)]" />
          <div className="h-9 w-32 animate-pulse rounded-lg bg-brand-cyan/20" />
        </div>
      </div>

      {/* KPI cards skeleton */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-xl border border-[var(--border)] bg-white p-4 shadow-xs"
          >
            <div className="h-3.5 w-24 animate-pulse rounded bg-[var(--surface-secondary)]" />
            <div className="mt-3 h-7 w-16 animate-pulse rounded bg-[var(--surface-secondary)]" />
          </div>
        ))}
      </div>

      {/* Main content card skeleton */}
      <div className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs">
        <div className="h-9 w-full max-w-sm animate-pulse rounded-lg bg-[var(--surface-secondary)]" />
        <div className="space-y-2.5 pt-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-11 w-full animate-pulse rounded-lg bg-[var(--surface-secondary)]/65"
            />
          ))}
        </div>
      </div>
    </div>
  );
}
