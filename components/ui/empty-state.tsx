"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { AlertCircle, Lock, RefreshCw } from "lucide-react";
import { Button, buttonClasses } from "./button";

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = "",
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center ${className}`.trim()}
    >
      {icon ? (
        <div
          className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface-secondary)] text-[var(--text-secondary)]"
          aria-hidden="true"
        >
          {icon}
        </div>
      ) : null}
      <h2 className="text-base font-semibold text-[var(--foreground)]">{title}</h2>
      {description ? (
        <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-6 py-8 text-center"
    >
      <AlertCircle
        className="mb-2.5 h-8 w-8 text-[var(--status-danger-fg)]"
        aria-hidden="true"
      />
      <h2 className="text-sm font-semibold text-[var(--status-danger-fg)]">
        {title}
      </h2>
      <p className="mt-1 max-w-md text-xs text-[var(--status-danger-fg)]/90">
        {message}
      </p>
      {onRetry ? (
        <Button
          variant="secondary"
          size="sm"
          onClick={onRetry}
          className="mt-4"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function AccessDeniedState({
  title = "You don't have access to this page",
  description = "Your current role does not include permission to view this section. If you think this is a mistake, contact your workspace administrator.",
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center shadow-xs">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--surface-secondary)] text-[var(--text-secondary)]">
        <Lock className="h-5 w-5" aria-hidden="true" />
      </div>
      <h1 className="text-lg font-semibold text-[var(--foreground)]">{title}</h1>
      <p className="mt-1.5 text-sm text-[var(--text-secondary)]">{description}</p>
      <Link
        href="/"
        className={`${buttonClasses({ variant: "primary", size: "md" })} mt-5`}
      >
        Back to Today
      </Link>
    </div>
  );
}
