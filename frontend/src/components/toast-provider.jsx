"use client";

import { createContext, useCallback, useContext, useMemo } from "react";
import { App as AntApp } from "antd";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

const ToastContext = createContext({
  notify: () => {},
});

export function ToastProvider({ children }) {
  const { notification } = AntApp.useApp();

  const notify = useCallback(
    ({ title, description = "", tone = "info", durationMs = 4000 }) => {
      const Icon =
        tone === "success"
          ? CheckCircle2
          : tone === "danger" || tone === "error"
            ? AlertCircle
            : Info;
      const color =
        tone === "success"
          ? "#047857"
          : tone === "danger" || tone === "error"
            ? "#b91c1c"
            : tone === "warning"
              ? "#b45309"
              : "#1e4b7a";

      const key = `${Date.now()}-${Math.random()}`;
      notification.open({
        key,
        title,
        description: description || undefined,
        placement: "bottomRight",
        duration: durationMs > 0 ? durationMs / 1000 : 0,
        icon: <Icon size={17} style={{ color, marginTop: 2 }} />,
        closeIcon: <X size={14} />,
      });
    },
    [notification]
  );

  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>{children}</ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
