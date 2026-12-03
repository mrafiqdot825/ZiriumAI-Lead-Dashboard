"use client";

import { useEffect } from "react";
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

export default function AppWorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const connectionIssue = isConnectionError(error.message || "");

  useEffect(() => {
    console.error("[AppWorkspaceError]", error);
  }, [error]);

  function handleRetry() {
    reset();
    router.refresh();
  }

  return (
    <div className="flex min-h-[70vh] w-full items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-white p-7 text-center shadow-xs">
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

        <h1 className="text-lg font-bold tracking-tight text-foreground">
          {connectionIssue
            ? "Unable to Reach the Server"
            : "This Page Hit an Error"}
        </h1>
        <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
          {connectionIssue
            ? "Your network or database connection dropped briefly. Reconnect and click Try Again."
            : "Something unexpected happened while loading this view. Your data is safe."}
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
            Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
