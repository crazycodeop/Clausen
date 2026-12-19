import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function FormField({
  label,
  htmlFor,
  description,
  error,
  required,
  rightSlot,
  children,
  className,
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      {label || rightSlot ? (
        <div className="flex items-center justify-between gap-2">
          {label ? (
            <Label
              htmlFor={htmlFor}
              className="text-xs font-medium text-foreground"
            >
              {label}
              {required ? (
                <span className="ml-0.5 text-destructive" aria-hidden="true">
                  *
                </span>
              ) : null}
            </Label>
          ) : (
            <span />
          )}
          {rightSlot}
        </div>
      ) : null}
      {children}
      {description && !error ? (
        <p className="text-[11px] leading-4 text-muted-foreground">{description}</p>
      ) : null}
      {error ? (
        <p role="alert" className="text-[11px] font-medium leading-4 text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
