import { cn } from "@/utils/cn";

const TONE_CLASSES = {
  neutral:
    "bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]",
  accent:
    "bg-[var(--accent-primary-subtle)] text-[var(--accent-primary)] border-transparent",
  success:
    "bg-[var(--status-success-bg)] text-[var(--status-success)] border-transparent",
  warning:
    "bg-[var(--status-warning-bg)] text-[var(--status-warning)] border-transparent",
  danger:
    "bg-[var(--status-danger-bg)] text-[var(--status-danger)] border-transparent",
  info: "bg-[var(--status-info-bg)] text-[var(--status-info)] border-transparent",
};

const DOT_CLASSES = {
  neutral: "bg-[var(--text-muted)]",
  accent: "bg-[var(--accent-primary)]",
  success: "bg-[var(--status-success)]",
  warning: "bg-[var(--status-warning)]",
  danger: "bg-[var(--status-danger)]",
  info: "bg-[var(--status-info)]",
};

export function Badge({
  children,
  tone = "neutral",
  dot = false,
  className,
  ...props
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium leading-4",
        TONE_CLASSES[tone] || TONE_CLASSES.neutral,
        className
      )}
      {...props}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className={cn(
            "h-1.5 w-1.5 rounded-full",
            DOT_CLASSES[tone] || DOT_CLASSES.neutral
          )}
        />
      ) : null}
      {children}
    </span>
  );
}

export function StatusPill({ status, tone = "neutral", className }) {
  return (
    <Badge tone={tone} dot className={className}>
      {status}
    </Badge>
  );
}
