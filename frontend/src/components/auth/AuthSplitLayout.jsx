"use client";

import Link from "next/link";
import { Button, Dropdown } from "antd";
import { Check, FileCheck2, History, Monitor, Moon, ShieldCheck, Sun } from "lucide-react";
import { ClausenLogo } from "@/components/brand-mark";
import { useTheme } from "@/context/ThemeContext";

export function AuthSplitLayout({
  children,
  heading = "Structured contract management for legal and operations teams.",
}) {
  const { mode, setMode } = useTheme();

  const themeItems = [
    {
      key: "light",
      icon: <Sun size={14} />,
      label: (
        <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 20 }}>
          Light {mode === "light" ? <Check size={13} /> : null}
        </span>
      ),
      onClick: () => setMode("light"),
    },
    {
      key: "dark",
      icon: <Moon size={14} />,
      label: (
        <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 20 }}>
          Dark {mode === "dark" ? <Check size={13} /> : null}
        </span>
      ),
      onClick: () => setMode("dark"),
    },
    {
      key: "system",
      icon: <Monitor size={14} />,
      label: (
        <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 20 }}>
          System {mode === "system" ? <Check size={13} /> : null}
        </span>
      ),
      onClick: () => setMode("system"),
    },
  ];

  const points = [
    {
      icon: History,
      title: "Immutable DOCX versioning",
      body: "Every desktop edit saves a new version with full comparison and PDF assembly.",
    },
    {
      icon: FileCheck2,
      title: "Dynamic reviews and approvals",
      body: "Assign internal reviewers, approvers, and signers with complete remark history.",
    },
    {
      icon: ShieldCheck,
      title: "OTP verified external signing",
      body: "Counterparties sign through a dedicated, restricted portal link.",
    },
  ];

  return (
    <div className="cl-auth-wrap">
      <div className="cl-auth-left">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Link href="/" style={{ display: "inline-flex", alignItems: "center" }}>
            <ClausenLogo height={22} />
          </Link>
          <Dropdown trigger={["click"]} placement="bottomRight" menu={{ items: themeItems }}>
            <Button
              size="small"
              aria-label="Theme"
              icon={
                mode === "dark" ? (
                  <Moon size={14} />
                ) : mode === "light" ? (
                  <Sun size={14} />
                ) : (
                  <Monitor size={14} />
                )
              }
            />
          </Dropdown>
        </div>

        <div className="cl-auth-card">{children}</div>

        <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
          © {new Date().getFullYear()} Clausen
        </div>
      </div>

      <div className="cl-auth-right">
        <div style={{ maxWidth: 440, margin: "0 auto", width: "100%" }}>
          <h2
            style={{
              fontSize: 22,
              fontWeight: 600,
              lineHeight: "30px",
              letterSpacing: "-0.025em",
              color: "var(--cl-text)",
              margin: "0 0 12px",
            }}
          >
            {heading}
          </h2>
          <p
            style={{
              color: "var(--cl-text-muted)",
              fontSize: 13.5,
              lineHeight: "21px",
              margin: "0 0 28px",
            }}
          >
            Draft from reusable templates, manage revisions through WebDAV, append legal
            stamp paper, and execute agreements with full auditability.
          </p>

          <div
            style={{
              border: "1px solid var(--cl-border)",
              borderRadius: 10,
              background: "var(--cl-surface)",
              overflow: "hidden",
            }}
          >
            {points.map(({ icon: Icon, title, body }, idx) => (
              <div
                key={title}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 12,
                  padding: "14px 16px",
                  borderBottom:
                    idx < points.length - 1 ? "1px solid var(--cl-border-subtle)" : "none",
                }}
              >
                <div
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 6,
                    background: "var(--cl-surface-subtle)",
                    border: "1px solid var(--cl-border-subtle)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "var(--cl-primary)",
                    flexShrink: 0,
                    marginTop: 1,
                  }}
                >
                  <Icon size={14} strokeWidth={1.75} />
                </div>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: "var(--cl-text)" }}>
                    {title}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--cl-text-muted)", marginTop: 2 }}>
                    {body}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
