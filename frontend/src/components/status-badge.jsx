import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const TONE_CLASSES = {
  neutral:
    "border-border bg-secondary text-[#4b5461] dark:text-secondary-foreground",
  accent:
    "border-brand-border bg-brand-accent-muted text-brand-accent-foreground",
  success:
    "border-success-border bg-success-subtle text-success",
  warning:
    "border-warning-border bg-warning-subtle text-warning",
  danger:
    "border-destructive-border bg-destructive-subtle text-destructive",
  info:
    "border-info-border bg-info-subtle text-info",
};

const DOT_CLASSES = {
  neutral: "bg-[#89919d]",
  accent: "bg-brand-accent",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  info: "bg-info",
};

export function StatusBadge({
  children,
  tone = "neutral",
  dot = false,
  className,
  ...props
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "h-[22px] gap-1.5 rounded-[5px] px-2 py-0 text-[11px] font-medium leading-none tracking-[0.005em]",
        TONE_CLASSES[tone] || TONE_CLASSES.neutral,
        className
      )}
      {...props}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            DOT_CLASSES[tone] || DOT_CLASSES.neutral
          )}
        />
      ) : null}
      {children}
    </Badge>
  );
}

export function StatusPill({ status, tone = "neutral", className, ...props }) {
  return (
    <StatusBadge tone={tone} dot className={className} {...props}>
      {status}
    </StatusBadge>
  );
}
