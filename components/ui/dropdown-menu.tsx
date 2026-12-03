"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export function DropdownMenu({
  trigger,
  children,
  align = "right",
  className = "",
  open: controlledOpen,
  onOpenChange,
}: {
  trigger: (props: {
    open: boolean;
    toggle: () => void;
  }) => ReactNode;
  children: (props: { close: () => void }) => ReactNode;
  align?: "left" | "right";
  className?: string;
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onOpenChange?.(next);
  };

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  });

  return (
    <div ref={containerRef} className="relative inline-block">
      {trigger({ open, toggle: () => setOpen(!open) })}
      {open ? (
        <div
          role="menu"
          className={`absolute z-40 mt-1.5 min-w-44 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-lg ${
            align === "right" ? "right-0" : "left-0"
          } ${className}`.trim()}
        >
          {children({ close: () => setOpen(false) })}
        </div>
      ) : null}
    </div>
  );
}

export function DropdownMenuItem({
  onClick,
  children,
  destructive = false,
  disabled = false,
}: {
  onClick?: () => void;
  children: ReactNode;
  destructive?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 ${
        destructive
          ? "text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]"
          : "text-[var(--foreground)] hover:bg-[var(--surface-secondary)]"
      }`}
    >
      {children}
    </button>
  );
}
