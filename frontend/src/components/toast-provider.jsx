"use client";

import { useCallback } from "react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";

export function ToastProvider({ children }) {
  return (
    <>
      {children}
      <Toaster position="bottom-right" richColors={false} closeButton />
    </>
  );
}

export function useToast() {
  const notify = useCallback(({ title, description, tone = "neutral" }) => {
    const opts = description ? { description } : undefined;
    switch (tone) {
      case "success":
        toast.success(title || description, description ? { description } : undefined);
        break;
      case "danger":
      case "error":
        toast.error(title || description, opts);
        break;
      case "warning":
        toast.warning(title || description, opts);
        break;
      case "info":
        toast.info(title || description, opts);
        break;
      default:
        toast(title || description, opts);
        break;
    }
  }, []);

  return { notify };
}
