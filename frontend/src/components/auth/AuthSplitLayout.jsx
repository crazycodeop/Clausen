"use client";

import { FileCheck2, History, ShieldCheck } from "lucide-react";
import { PublicFooter, PublicHeader } from "@/components/layout/PublicChrome";

export function AuthSplitLayout({
  children,
  heading = "Structured contract management for legal and operations teams.",
}) {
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
      body: "External parties sign through a dedicated, restricted portal link.",
    },
  ];

  return (
    <div className="cl-pub-shell">
      <PublicHeader />

      <div className="cl-auth-wrap">
        <div className="cl-auth-left">
          <main className="cl-auth-body">
            <div className="cl-auth-card">{children}</div>
          </main>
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

          <div
            style={{
              marginTop: 14,
              padding: "14px 16px",
              border: "1px solid var(--cl-border)",
              borderRadius: 10,
              background: "var(--cl-surface)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div className="font-mono-meta" style={{ fontSize: 11.5, color: "var(--cl-text-muted)" }}>
                CON-2026-0001
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--cl-text)", marginTop: 2 }}>
                Master Services Agreement
              </div>
            </div>
            <span className="cl-pub-status-chip">Executed</span>
          </div>
        </div>
      </div>
      </div>

      <PublicFooter />
    </div>
  );
}
