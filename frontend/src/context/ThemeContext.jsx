"use client";

import { useCallback } from "react";
import { ThemeProvider as NextThemesProvider, useTheme as useNextTheme } from "next-themes";

export function ThemeProvider({ children, defaultTheme = "light" }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme={defaultTheme}
      enableSystem={false}
      disableTransitionOnChange
      storageKey="cms_theme"
    >
      {children}
    </NextThemesProvider>
  );
}

export function useTheme() {
  const ctx = useNextTheme();
  const activeTheme = ctx.resolvedTheme || ctx.theme || "light";

  const toggleTheme = useCallback(() => {
    ctx.setTheme(activeTheme === "dark" ? "light" : "dark");
  }, [activeTheme, ctx]);

  return {
    theme: activeTheme,
    rawTheme: ctx.theme,
    setTheme: ctx.setTheme,
    toggleTheme,
  };
}
