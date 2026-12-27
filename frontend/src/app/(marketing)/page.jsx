"use client";

import Link from "next/link";
import { Button, Space } from "antd";
import { ClausenLogo } from "@/components/brand-mark";
import { useAuth } from "@/context/AuthContext";

export default function HomePage() {
  const { isAuthenticated } = useAuth();

  return (
    <div className="cl-shell">
      <header className="cl-header">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
            maxWidth: 1120,
            margin: "0 auto",
          }}
        >
          <ClausenLogo height={24} />
          <Space>
            {isAuthenticated ? (
              <Link href="/dashboard">
                <Button type="primary" size="small">
                  Open Workspace
                </Button>
              </Link>
            ) : (
              <>
                <Link href="/login">
                  <Button size="small">Sign In</Button>
                </Link>
                <Link href="/register">
                  <Button type="primary" size="small">
                    Create Account
                  </Button>
                </Link>
              </>
            )}
          </Space>
        </div>
      </header>

      <main
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          width: "100%",
          maxWidth: 1120,
          margin: "0 auto",
          padding: "48px 24px",
        }}
      >
        <div style={{ maxWidth: 640 }}>
          <h1 style={{ fontSize: 38, lineHeight: 1.15, fontWeight: 600, margin: "0 0 16px" }}>
            Contract management built for clarity.
          </h1>
          <p style={{ fontSize: 16, color: "var(--cl-text-muted)", margin: "0 0 24px" }}>
            Create contracts from approved templates, edit in Word through WebDAV, run
            dynamic review and approval cycles, manage stamp paper and appendices, and
            execute agreements with verified electronic signing.
          </p>
          <Space wrap>
            <Link href={isAuthenticated ? "/dashboard" : "/login"}>
              <Button type="primary" size="large">
                {isAuthenticated ? "Go to Dashboard" : "Sign In"}
              </Button>
            </Link>
            <Link href="/register">
              <Button size="large">Create Organization</Button>
            </Link>
          </Space>
        </div>
      </main>

      <footer className="cl-footer">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            maxWidth: 1120,
            margin: "0 auto",
          }}
        >
          <span>Clausen Contract Management</span>
          <span>© {new Date().getFullYear()} Clausen</span>
        </div>
      </footer>
    </div>
  );
}
