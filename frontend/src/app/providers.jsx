"use client";

import { useMemo, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App as AntApp, ConfigProvider, theme as antdTheme } from "antd";
import { ToastProvider } from "@/components/toast-provider";
import { AuthProvider } from "@/context/AuthContext";
import { ThemeProvider, useTheme } from "@/context/ThemeContext";

function AntdThemeBridge({ children }) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  const themeConfig = useMemo(
    () => ({
      algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
      token: {
        colorPrimary: isDark ? "#60a0dc" : "#1b4673",
        colorLink: isDark ? "#7cb4e6" : "#1b4673",
        colorLinkHover: isDark ? "#9ec8ed" : "#14365a",
        colorInfo: isDark ? "#60a0dc" : "#1b4673",
        colorSuccess: isDark ? "#34d399" : "#047857",
        colorWarning: isDark ? "#fbbf24" : "#b45309",
        colorError: isDark ? "#f87171" : "#b91c1c",
        colorBgLayout: isDark ? "#0d1014" : "#f6f7f9",
        colorBgContainer: isDark ? "#14181e" : "#ffffff",
        colorBgElevated: isDark ? "#1a2028" : "#ffffff",
        colorFillAlter: isDark ? "#181d24" : "#f8f9fb",
        colorBorder: isDark ? "#262d36" : "#e2e5ea",
        colorBorderSecondary: isDark ? "#1e242c" : "#eceef2",
        colorText: isDark ? "#edf0f3" : "#14181f",
        colorTextSecondary: isDark ? "#939eab" : "#5b6472",
        colorTextPlaceholder: isDark ? "#667085" : "#8c95a3",
        borderRadius: 7,
        borderRadiusLG: 10,
        borderRadiusSM: 5,
        controlHeight: 34,
        controlHeightSM: 28,
        controlHeightLG: 40,
        fontFamily:
          'var(--font-geist-sans), system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
        fontSize: 13,
        lineHeight: 1.5,
      },
      components: {
        Layout: {
          headerBg: isDark ? "#14181e" : "#ffffff",
          bodyBg: isDark ? "#0d1014" : "#f6f7f9",
          footerBg: "transparent",
        },
        Card: {
          headerFontSize: 13.5,
          paddingLG: 18,
          headerHeight: 46,
        },
        Table: {
          headerBg: isDark ? "#181d24" : "#f8f9fb",
          headerColor: isDark ? "#939eab" : "#5b6472",
          rowHoverBg: isDark ? "#181d24" : "#f8f9fb",
          cellPaddingBlock: 13,
          cellPaddingInline: 16,
          headerBorderRadius: 0,
        },
        Tabs: {
          itemColor: isDark ? "#939eab" : "#5b6472",
          itemSelectedColor: isDark ? "#edf0f3" : "#14181f",
          itemHoverColor: isDark ? "#edf0f3" : "#14181f",
          inkBarColor: isDark ? "#60a0dc" : "#1b4673",
          titleFontSize: 13,
        },
        Button: {
          primaryShadow: "none",
          defaultShadow: "none",
          dangerShadow: "none",
          paddingInline: 14,
          paddingInlineSM: 10,
          contentFontSizeSM: 12.5,
          fontWeight: 500,
        },
        Input: {
          paddingInline: 11,
          activeBorderColor: isDark ? "#60a0dc" : "#1b4673",
          hoverBorderColor: isDark ? "#39434f" : "#c5ccd5",
        },
        Select: {
          optionSelectedBg: isDark ? "rgba(96, 160, 220, 0.16)" : "#eef3f8",
        },
        Tag: {
          borderRadiusSM: 5,
        },
        Breadcrumb: {
          fontSize: 12.5,
          itemColor: isDark ? "#939eab" : "#5b6472",
          lastItemColor: isDark ? "#edf0f3" : "#14181f",
          separatorColor: isDark ? "#4b5563" : "#9ca3af",
        },
      },
    }),
    [isDark]
  );

  return (
    <ConfigProvider theme={themeConfig}>
      <AntApp>
        <ToastProvider>{children}</ToastProvider>
      </AntApp>
    </ConfigProvider>
  );
}

export function Providers({ children }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30 * 1000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultMode="system">
        <AuthProvider>
          <AntdThemeBridge>{children}</AntdThemeBridge>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
