import Link from "next/link";
import { Home, SearchX, Users } from "lucide-react";

export default function AppWorkspaceNotFound() {
  return (
    <div className="flex min-h-[70vh] w-full items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-white p-7 text-center shadow-xs">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-cyan/10 text-brand-cyan-deep">
          <SearchX className="h-6 w-6" aria-hidden="true" />
        </div>

        <span className="inline-block rounded-full bg-[var(--surface-secondary)] px-3 py-0.5 text-xs font-bold tracking-wider text-brand-cyan-deep">
          404 · NOT FOUND
        </span>

        <h1 className="mt-2.5 text-lg font-bold tracking-tight text-foreground">
          Record or Page Not Found
        </h1>
        <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
          This lead, account, or workspace page doesn&apos;t exist or you no longer have access to it.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <Link
            href="/"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-cyan-deep"
          >
            <Home className="h-3.5 w-3.5" aria-hidden="true" />
            Dashboard
          </Link>
          <Link
            href="/leads"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-white px-4 text-xs font-semibold text-foreground shadow-xs transition hover:bg-[var(--surface-secondary)]"
          >
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            Lead Register
          </Link>
        </div>
      </div>
    </div>
  );
}
