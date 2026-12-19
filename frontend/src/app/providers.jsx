"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { CommandPalette } from "@/components/command-palette";
import { ToastProvider } from "@/components/toast-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/context/AuthContext";
import { CommandPaletteProvider } from "@/context/CommandPaletteContext";
import { PreferencesProvider } from "@/context/PreferencesContext";
import { ThemeProvider } from "@/context/ThemeContext";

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
      <MotionConfig reducedMotion="user">
        <ThemeProvider defaultTheme="light">
          <PreferencesProvider>
            <AuthProvider>
              <TooltipProvider delayDuration={200}>
                <ToastProvider>
                  <CommandPaletteProvider>
                    {children}
                    <CommandPalette />
                  </CommandPaletteProvider>
                </ToastProvider>
              </TooltipProvider>
            </AuthProvider>
          </PreferencesProvider>
        </ThemeProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}
