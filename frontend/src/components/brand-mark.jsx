import { cn } from "@/lib/utils";

/**
 * Official supplied Clausen brand assets (derived from /logo1.svg and /favicon1.svg).
 * Automatically swaps light and dark variants with the active theme.
 */
export function ClausenMark({ className = "size-6" }) {
  return (
    <span className={cn("relative inline-flex shrink-0 items-center justify-center", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/clausen-favicon-light.svg"
        alt="Clausen"
        className="size-full object-contain dark:hidden"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/clausen-favicon-dark.svg"
        alt="Clausen"
        className="hidden size-full object-contain dark:block"
      />
    </span>
  );
}

export function ClausenLogo({
  showWordmark = true,
  className,
  markClassName = "size-6",
  wordmarkClassName = "h-5 w-auto",
}) {
  if (!showWordmark) {
    return <ClausenMark className={markClassName} />;
  }

  return (
    <span className={cn("inline-flex shrink-0 items-center", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/clausen-logo-light.svg"
        alt="Clausen"
        className={cn(wordmarkClassName, "object-contain dark:hidden")}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/clausen-logo-dark.svg"
        alt="Clausen"
        className={cn("hidden object-contain dark:block", wordmarkClassName)}
      />
    </span>
  );
}

export const BrandMark = ClausenMark;
