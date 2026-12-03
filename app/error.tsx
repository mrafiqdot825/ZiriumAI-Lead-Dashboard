"use client";

import { useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Home, RefreshCw, WifiOff } from "lucide-react";

function isConnectionError(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes("enotfound") ||
    m.includes("econnrefused") ||
    m.includes("etimedout") ||
    m.includes("fetch failed") ||
    m.includes("pooler.supabase.com") ||
    m.includes("network")
  );
}

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const connectionIssue = isConnectionError(error.message || "");

  useEffect(() => {
    console.error("[RootError]", error);
  }, [error]);

  function handleRetry() {
    reset();
    router.refresh();
  }

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-background p-6 text-foreground">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-white p-7 text-center shadow-sm">
        <div className="mx-auto mb-4 flex items-center justify-center gap-2.5">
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

        <div
          className={`mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full ${
            connectionIssue
              ? "bg-amber-50 text-amber-600"
              : "bg-red-50 text-red-600"
          }`}
        >
          {connectionIssue ? (
            <WifiOff className="h-6 w-6" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          )}
        </div>

        <h1 className="text-xl font-bold tracking-tight text-foreground">
          {connectionIssue
            ? "Connection Temporarily Unavailable"
            : "Something Went Wrong"}
        </h1>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          {connectionIssue
            ? "We couldn't reach the database right now. Check your internet connection or VPN and try again."
            : "An unexpected error occurred while loading this page. You can retry or return to the dashboard."}
        </p>

        {error.digest ? (
          <p className="mt-3 font-mono text-[11px] text-[var(--text-secondary)]">
            Reference: {error.digest}
          </p>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-cyan-deep"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Try Again
          </button>
          <Link
            href="/"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-white px-4 text-xs font-semibold text-foreground shadow-xs transition hover:bg-[var(--surface-secondary)]"
          >
            <Home className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
