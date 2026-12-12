"use client";

import { createContext, useCallback, useContext, useState } from "react";
import * as ToastPrimitive from "@radix-ui/react-toast";
import { X } from "lucide-react";
import { cn } from "@/utils/cn";

const ToastContext = createContext({
  notify: () => {},
});

const TONE_BORDER = {
  neutral: "border-[var(--border-subtle)]",
  success: "border-l-4 border-l-[var(--status-success)]",
  warning: "border-l-4 border-l-[var(--status-warning)]",
  danger: "border-l-4 border-l-[var(--status-danger)]",
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const notify = useCallback(({ title, description, tone = "neutral" }) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, title, description, tone }]);
  }, []);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ notify }}>
      <ToastPrimitive.Provider swipeDirection="right" duration={4500}>
        {children}
        {toasts.map((toast) => (
          <ToastPrimitive.Root
            key={toast.id}
            open
            onOpenChange={(open) => {
              if (!open) dismiss(toast.id);
            }}
            className={cn(
              "flex items-start justify-between gap-3 rounded-md border bg-[var(--bg-surface)] p-3.5 shadow-md",
              TONE_BORDER[toast.tone] || TONE_BORDER.neutral
            )}
          >
            <div>
              {toast.title ? (
                <ToastPrimitive.Title className="text-sm font-medium text-[var(--text-primary)]">
                  {toast.title}
                </ToastPrimitive.Title>
              ) : null}
              {toast.description ? (
                <ToastPrimitive.Description className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  {toast.description}
                </ToastPrimitive.Description>
              ) : null}
            </div>
            <ToastPrimitive.Close
              aria-label="Dismiss notification"
              className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </ToastPrimitive.Close>
          </ToastPrimitive.Root>
        ))}
        <ToastPrimitive.Viewport className="fixed bottom-4 right-4 z-[60] flex w-full max-w-sm flex-col gap-2 outline-none" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
