"use client";

import { Check } from "lucide-react";

export interface StepItem {
  id: number;
  label: string;
  description?: string;
}

export function Stepper({
  steps,
  currentStep,
  onStepClick,
}: {
  steps: readonly StepItem[];
  currentStep: number;
  onStepClick?: (stepId: number) => void;
}) {
  return (
    <nav aria-label="Progress" className="w-full">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {steps.map((step) => {
          const isCompleted = step.id < currentStep;
          const isCurrent = step.id === currentStep;
          const clickable = Boolean(onStepClick && isCompleted);

          return (
            <li key={step.id}>
              <button
                type="button"
                disabled={!clickable}
                onClick={() => clickable && onStepClick?.(step.id)}
                aria-current={isCurrent ? "step" : undefined}
                className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                  isCurrent
                    ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--foreground)]"
                    : isCompleted
                      ? "cursor-pointer border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] hover:bg-[var(--surface-secondary)]"
                      : "cursor-default border-[var(--border)] bg-[var(--surface)]/60 text-[var(--text-muted)]"
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                    isCompleted
                      ? "bg-[var(--primary)] text-white"
                      : isCurrent
                        ? "bg-[var(--primary)] text-white"
                        : "bg-[var(--surface-secondary)] text-[var(--text-secondary)]"
                  }`}
                >
                  {isCompleted ? (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    step.id
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold">
                    {step.label}
                  </span>
                  {step.description ? (
                    <span className="hidden truncate text-[11px] text-[var(--text-secondary)] sm:block">
                      {step.description}
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
