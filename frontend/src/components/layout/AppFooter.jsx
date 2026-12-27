"use client";

import { AppContainer } from "@/components/layout/AppContainer";

export function AppFooter() {
  return (
    <footer className="cl-footer">
      <AppContainer className="cl-footer-row">
        <span>Clausen Contract Management</span>
        <span className="cl-tabular">© {new Date().getFullYear()} Clausen</span>
      </AppContainer>
    </footer>
  );
}
