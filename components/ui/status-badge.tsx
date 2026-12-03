"use client";

export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral";

const TONE_CLASSES: Record<StatusTone, string> = {
  success:
    "bg-[var(--status-success-bg)] text-[var(--status-success-fg)] border-[var(--status-success-border)]",
  warning:
    "bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border-[var(--status-warning-border)]",
  danger:
    "bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] border-[var(--status-danger-border)]",
  info:
    "bg-[var(--status-info-bg)] text-[var(--status-info-fg)] border-[var(--status-info-border)]",
  neutral:
    "bg-[var(--status-neutral-bg)] text-[var(--status-neutral-fg)] border-[var(--status-neutral-border)]",
};

export function inferStatusTone(
  codeOrLabel?: string | null,
  kind?: string | null,
): StatusTone {
  const k = (kind ?? "").toLowerCase();
  if (k === "closed_positive") return "success";
  if (k === "closed_negative" || k === "channel_blocked") return "danger";
  if (k === "closed_soft") return "neutral";

  const text = (codeOrLabel ?? "").toLowerCase();
  if (
    text.includes("won") ||
    text.includes("meeting") ||
    text.includes("proposal") ||
    text.includes("active") ||
    text.includes("ready") ||
    text.includes("approved")
  ) {
    return "success";
  }
  if (
    text.includes("replied") ||
    text.includes("pending") ||
    text.includes("due") ||
    text.includes("review") ||
    text.includes("warning")
  ) {
    return "warning";
  }
  if (
    text.includes("not_interested") ||
    text.includes("not interested") ||
    text.includes("bounced") ||
    text.includes("blocked") ||
    text.includes("rejected") ||
    text.includes("overdue") ||
    text.includes("limit") ||
    text.includes("dnc")
  ) {
    return "danger";
  }
  if (
    text.includes("contacted") ||
    text.includes("connection") ||
    text.includes("sent") ||
    text.includes("open")
  ) {
    return "info";
  }
  return "neutral";
}

export function StatusBadge({
  label,
  tone,
  kind,
  className = "",
}: {
  label: string;
  tone?: StatusTone;
  kind?: string | null;
  className?: string;
}) {
  const resolved = tone ?? inferStatusTone(label, kind);
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[resolved]} ${className}`.trim()}
    >
      {label}
    </span>
  );
}
