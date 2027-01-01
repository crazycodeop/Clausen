"use client";

import Link from "next/link";
import { AppContainer } from "@/components/layout/AppContainer";

export function AppFooter() {
  return (
    <footer className="cl-footer">
      <AppContainer className="cl-footer-row">
        <div className="cl-footer-left">
          <span className="cl-footer-brand">Clausen</span>
          <span className="cl-tabular" suppressHydrationWarning>
            © {new Date().getFullYear()} Clausen
          </span>
        </div>
        <div className="cl-footer-links">
          <Link href="/" className="cl-footer-link">
            Platform
          </Link>
          <Link href="/security" className="cl-footer-link">
            Security
          </Link>
          <Link href="/settings" className="cl-footer-link">
            Settings
          </Link>
        </div>
      </AppContainer>
    </footer>
  );
}
