"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  RotateCcw,
  X,
} from "lucide-react";

export type ToastVariant = "success" | "error" | "info" | "warning";

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

export interface ToastOptions {
  title?: string;
  durationMs?: number;
  action?: ToastAction;
}

interface ToastItem {
  id: string;
  variant: ToastVariant;
  title?: string;
  message: string;
  action?: ToastAction;
}

interface ToastContextValue {
  notify: (variant: ToastVariant, message: string, options?: ToastOptions) => string;
  success: (message: string, options?: ToastOptions) => string;
  error: (message: string, options?: ToastOptions) => string;
  info: (message: string, options?: ToastOptions) => string;
  warning: (message: string, options?: ToastOptions) => string;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const VARIANT_STYLES: Record<
  ToastVariant,
  {
    container: string;
    icon: typeof CheckCircle2;
    iconClass: string;
    accentBar: string;
  }
> = {
  success: {
    container: "border-emerald-200 bg-[var(--surface)] text-foreground",
    icon: CheckCircle2,
    iconClass: "text-emerald-600",
    accentBar: "bg-emerald-500",
  },
  error: {
    container: "border-red-200 bg-[var(--surface)] text-foreground",
    icon: AlertCircle,
    iconClass: "text-red-600",
    accentBar: "bg-red-500",
  },
  warning: {
    container: "border-amber-200 bg-[var(--surface)] text-foreground",
    icon: AlertTriangle,
    iconClass: "text-amber-600",
    accentBar: "bg-amber-500",
  },
  info: {
    container: "border-brand-cyan/30 bg-[var(--surface)] text-foreground",
    icon: Info,
    iconClass: "text-brand-cyan",
    accentBar: "bg-brand-cyan",
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: string) => {
    const existing = timersRef.current.get(id);
    if (existing) {
      clearTimeout(existing);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (variant: ToastVariant, message: string, options?: ToastOptions): string => {
      const id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const item: ToastItem = {
        id,
        variant,
        title: options?.title,
        message,
        action: options?.action,
      };

      setToasts((prev) => [...prev.slice(-4), item]);

      const duration = options?.durationMs ?? (options?.action ? 7000 : 4500);
      if (duration > 0) {
        const timer = setTimeout(() => {
          timersRef.current.delete(id);
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, duration);
        timersRef.current.set(id, timer);
      }

      return id;
    },
    [],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({
      notify,
      success: (message, options) => notify("success", message, options),
      error: (message, options) => notify("error", message, options),
      info: (message, options) => notify("info", message, options),
      warning: (message, options) => notify("warning", message, options),
      dismiss,
    }),
    [notify, dismiss],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}

      {/* Floating bottom-right toast viewport */}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2.5 sm:right-5 sm:bottom-5"
      >
        {toasts.map((t) => {
          const style = VARIANT_STYLES[t.variant];
          const Icon = style.icon;
          return (
            <div
              key={t.id}
              role={t.variant === "error" ? "alert" : "status"}
              className={`pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-xl border p-3.5 shadow-lg transition-all ${style.container}`}
            >
              <span className={`absolute inset-y-0 left-0 w-1 ${style.accentBar}`} />
              <Icon
                className={`mt-0.5 h-5 w-5 shrink-0 ${style.iconClass}`}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1 text-xs">
                {t.title ? (
                  <p className="font-semibold text-foreground">{t.title}</p>
                ) : null}
                <p className="leading-relaxed text-[var(--text-secondary)]">
                  {t.message}
                </p>
                {t.action ? (
                  <button
                    type="button"
                    onClick={() => {
                      const fn = t.action?.onClick;
                      dismiss(t.id);
                      if (fn) void fn();
                    }}
                    className="mt-2 inline-flex h-7 items-center gap-1 rounded-md bg-brand-cyan/10 px-2.5 text-xs font-semibold text-brand-cyan-deep transition hover:bg-brand-cyan hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    {t.action.label}
                  </button>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Dismiss notification"
                className="rounded-md p-1 text-[var(--text-secondary)] transition hover:bg-[var(--surface-secondary)] hover:text-foreground"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

const NOOP_TOAST: ToastContextValue = {
  notify: () => "",
  success: () => "",
  error: () => "",
  info: () => "",
  warning: () => "",
  dismiss: () => {},
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  return ctx ?? NOOP_TOAST;
}
