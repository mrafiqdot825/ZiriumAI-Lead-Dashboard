import Image from "next/image";
import Link from "next/link";
import { Home, SearchX, Users } from "lucide-react";

export default function RootNotFound() {
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-background p-6 text-foreground">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-white p-7 text-center shadow-sm">
        <div className="mx-auto mb-4 flex items-center justify-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-cyan-deep/10 p-1.5">
            <Image
              src="/images/zirium-mark.jpg"
              alt="Zirium logo"
              width={28}
              height={28}
              className="h-7 w-auto object-contain"
            />
          </span>
        </div>

        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-cyan/10 text-brand-cyan-deep">
          <SearchX className="h-6 w-6" aria-hidden="true" />
        </div>

        <span className="inline-block rounded-full bg-[var(--surface-secondary)] px-3 py-0.5 text-xs font-bold tracking-wider text-brand-cyan-deep">
          404 · NOT FOUND
        </span>

        <h1 className="mt-2.5 text-xl font-bold tracking-tight text-foreground">
          Page Not Found
        </h1>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          The page, lead, or account you&apos;re looking for doesn&apos;t exist or may have been moved.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <Link
            href="/"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-cyan-deep"
          >
            <Home className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Dashboard
          </Link>
          <Link
            href="/leads"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-white px-4 text-xs font-semibold text-foreground shadow-xs transition hover:bg-[var(--surface-secondary)]"
          >
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            Open Leads
          </Link>
        </div>
      </div>
    </div>
  );
}
