import { FileText } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Clean empty-state icon container rendered exclusively with Lucide React.
 */
export function EmptyStateIcon({ icon: Icon = FileText, className }) {
  return (
    <div
      className={cn(
        "mb-3 flex size-11 items-center justify-center rounded-[8px] border border-border bg-secondary/80 text-muted-foreground",
        className
      )}
      aria-hidden="true"
    >
      <Icon className="size-6" strokeWidth={1.6} />
    </div>
  );
}
