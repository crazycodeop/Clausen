"use client";

import { forwardRef } from "react";
import { cn } from "@/utils/cn";

export const Input = forwardRef(function Input(
  { className, type = "text", error, ...props },
  ref
) {
  return (
    <input
      ref={ref}
      type={type}
      aria-invalid={Boolean(error) || undefined}
      className={cn(
        "flex h-9 w-full rounded-md border bg-[var(--bg-surface)] px-3 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-50",
        error
          ? "border-[var(--status-danger)]"
          : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]",
        className
      )}
      {...props}
    />
  );
});

export const Textarea = forwardRef(function Textarea(
  { className, error, ...props },
  ref
) {
  return (
    <textarea
      ref={ref}
      aria-invalid={Boolean(error) || undefined}
      className={cn(
        "flex min-h-[84px] w-full rounded-md border bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-50",
        error
          ? "border-[var(--status-danger)]"
          : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]",
        className
      )}
      {...props}
    />
  );
});
