import { FileText } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Restrained empty-state Lucide icon without decorative container chrome.
 */
export function EmptyStateIcon({ icon: Icon = FileText, className }) {
  return (
    <Icon
      aria-hidden="true"
      className={cn("mb-2.5 size-6 text-muted-foreground/65", className)}
      strokeWidth={1.5}
    />
  );
}
