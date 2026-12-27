"use client";

import { AppContainer } from "@/components/layout/AppContainer";

export function AppMain({ children }) {
  return (
    <main className="cl-main">
      <AppContainer>{children}</AppContainer>
    </main>
  );
}
