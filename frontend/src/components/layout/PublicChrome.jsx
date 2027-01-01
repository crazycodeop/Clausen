"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button, Tooltip } from "antd";
import { Moon, Sun } from "lucide-react";
import { ClausenLogo } from "@/components/brand-mark";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";

export function PublicHeader() {
  const pathname = usePathname();
  const { isAuthenticated } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const hideSignInButton = !isAuthenticated && pathname === "/login";

  return (
    <header className="cl-pub-header">
      <div className="cl-pub-container cl-pub-header-row">
        <Link href="/" className="cl-brand-link" aria-label="Clausen Home">
          <ClausenLogo height={22} />
        </Link>

        <nav className="cl-pub-nav" aria-label="Public navigation">
          <Link
            href="/"
            className={`cl-pub-nav-link${pathname === "/" ? " is-active" : ""}`}
          >
            Platform
          </Link>
          <Link
            href="/security"
            className={`cl-pub-nav-link${pathname === "/security" ? " is-active" : ""}`}
          >
            Security
          </Link>
        </nav>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Tooltip title={resolvedTheme === "dark" ? "Switch to light" : "Switch to dark"}>
            <button
              type="button"
              className="cl-icon-btn"
              aria-label="Toggle theme"
              onClick={toggleTheme}
            >
              {resolvedTheme === "dark" ? (
                <Sun size={15} strokeWidth={1.75} />
              ) : (
                <Moon size={15} strokeWidth={1.75} />
              )}
            </button>
          </Tooltip>
          {hideSignInButton ? null : (
            <Link href={isAuthenticated ? "/dashboard" : "/login"}>
              <Button type="primary" size="small">
                {isAuthenticated ? "Open Workspace" : "Sign In"}
              </Button>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

export function PublicFooter() {
  const { isAuthenticated } = useAuth();
  return (
    <footer className="cl-footer">
      <div className="cl-pub-container cl-footer-row">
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
          <Link href={isAuthenticated ? "/dashboard" : "/login"} className="cl-footer-link">
            {isAuthenticated ? "Workspace" : "Sign In"}
          </Link>
        </div>
      </div>
    </footer>
  );
}
