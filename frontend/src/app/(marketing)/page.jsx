"use client";

import Link from "next/link";
import { Button } from "antd";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  FileDiff,
  FileText,
  KeyRound,
  Lock,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { PublicFooter, PublicHeader } from "@/components/layout/PublicChrome";
import { useAuth } from "@/context/AuthContext";

const CAPABILITIES = [
  {
    icon: FileText,
    title: "Template Drafting & Versioning",
    detail:
      "Generate agreements from approved templates with clause libraries, stamp paper page-one merging, and full version history.",
  },
  {
    icon: Sparkles,
    title: "AI Contract Assistant",
    detail:
      "Ask questions about active contracts in plain English and receive answers grounded directly in cited pages and versions.",
  },
  {
    icon: FileDiff,
    title: "Redline Review & Compare Versions",
    detail:
      "Compare saved versions side-by-side and review incoming external revisions change-by-change with AI explanations.",
  },
  {
    icon: ShieldAlert,
    title: "Risk & Compliance Portfolio",
    detail:
      "Track identified risks across contracts grouped by agreement, distinguishing AI findings from manual counsel entries.",
  },
  {
    icon: CalendarClock,
    title: "Obligations & Renewal Schedules",
    detail:
      "Monitor deliverables, payment commitments, notice deadlines, and renewals with human-confirmed AI extraction.",
  },
  {
    icon: ShieldCheck,
    title: "Verified E-Signatures & Audit Trail",
    detail:
      "Execute agreements through DocuSign with email OTP verification for external parties and append-only activity logs.",
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Draft",
    detail: "Start from approved templates with structured metadata and clause reuse.",
  },
  {
    step: "02",
    title: "Review & Negotiate",
    detail: "Collaborate internally or externally with pinned threads and redline tracking.",
  },
  {
    step: "03",
    title: "Approve & Sign",
    detail: "Route dynamic approvals and execute agreements with verified DocuSign signing.",
  },
  {
    step: "04",
    title: "Track Obligations",
    detail: "Manage commitments, notice windows, renewals, and portfolio risk exposure.",
  },
];

const SECURITY_PILLARS = [
  { icon: ShieldCheck, label: "Tenant isolation" },
  { icon: Lock, label: "RBAC & 2FA" },
  { icon: KeyRound, label: "Encrypted credentials" },
  { icon: CheckCircle2, label: "Immutable audit trail" },
];

export default function HomePage() {
  const { isAuthenticated } = useAuth();
  const primaryHref = isAuthenticated ? "/dashboard" : "/login";

  return (
    <div className="cl-pub-shell">
      <PublicHeader />

      <main style={{ flex: 1 }}>
        {/* Hero */}
        <section className="cl-pub-section cl-pub-hero-wrap">
          <div className="cl-pub-container cl-pub-hero-grid">
            <div style={{ minWidth: 0 }}>
              <span className="cl-pub-eyebrow">Enterprise CLM</span>
              <h1 className="cl-pub-h1">Contract management built for clarity.</h1>
              <p className="cl-pub-lead">
                Draft from approved templates, edit in Word through WebDAV, orchestrate
                dynamic review and approval cycles, query agreements with cited AI, and
                execute contracts with verified electronic signing.
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                <Link href={primaryHref}>
                  <Button type="primary" size="large">
                    {isAuthenticated ? "Open Workspace" : "Sign In"}
                  </Button>
                </Link>
                <Link href="/security">
                  <Button size="large">Security Architecture</Button>
                </Link>
              </div>
            </div>

            {/* Miniature authentic Clausen workspace preview */}
            <div className="cl-pub-preview" aria-hidden="true">
              <div className="cl-pub-preview-head">
                <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <span
                    className="font-mono-meta"
                    style={{ fontWeight: 600, color: "var(--cl-text)", whiteSpace: "nowrap", flexShrink: 0 }}
                  >
                    CON-2026-0001
                  </span>
                  <span style={{ color: "var(--cl-text-muted)" }}>/</span>
                  <span
                    style={{
                      fontSize: 12.5,
                      color: "var(--cl-text-secondary)",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    Master Services Agreement
                  </span>
                </div>
                <span className="cl-pub-status-chip">Executed</span>
              </div>

              <div className="cl-pub-preview-tabs">
                <span className="is-active">Document</span>
                <span>Collaboration</span>
                <span>AI Assistant</span>
                <span>Risk & Clauses</span>
              </div>

              <div className="cl-pub-preview-body">
                <div className="cl-pub-preview-meta">
                  <div>
                    <div className="cl-pub-preview-label">Effective Date</div>
                    <div className="font-mono-meta" style={{ color: "var(--cl-text)" }}>
                      2026-12-30
                    </div>
                  </div>
                  <div>
                    <div className="cl-pub-preview-label">Contract Value</div>
                    <div className="font-mono-meta" style={{ color: "var(--cl-text)" }}>
                      INR 8,88,777
                    </div>
                  </div>
                </div>

                <div className="cl-pub-preview-clause">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: 6,
                    }}
                  >
                    <span style={{ fontSize: 12, fontWeight: 600, color: "var(--cl-text)" }}>
                      Section 4.2 — Limitation of Liability
                    </span>
                    <span className="font-mono-meta" style={{ fontSize: 11, color: "var(--cl-text-muted)" }}>
                      v2
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: 12, lineHeight: 1.55, color: "var(--cl-text-secondary)" }}>
                    Except for breaches of confidentiality or indemnification obligations,
                    each party&apos;s aggregate liability shall not exceed total fees paid in
                    the twelve months preceding the claim.
                  </p>
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 8,
                    paddingTop: 4,
                    fontSize: 11.5,
                    color: "var(--cl-text-muted)",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <CheckCircle2 size={13} style={{ color: "var(--cl-success-text)" }} />
                    DocuSign Envelope Verified
                  </span>
                  <span className="font-mono-meta">Page 1 of 2</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Core Capabilities */}
        <section className="cl-pub-section">
          <div className="cl-pub-container">
            <div style={{ marginBottom: 24 }}>
              <h2 className="cl-pub-h2">Core Capabilities</h2>
              <p className="cl-pub-sub">
                Structured control across every stage of the contract lifecycle.
              </p>
            </div>
            <div className="cl-pub-cap-grid">
              {CAPABILITIES.map(({ icon: Icon, title, detail }) => (
                <div key={title} className="cl-pub-card">
                  <div className="cl-pub-icon-box">
                    <Icon size={16} strokeWidth={1.8} />
                  </div>
                  <h3 className="cl-pub-h3">{title}</h3>
                  <p className="cl-pub-card-text">{detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Operational Workflow */}
        <section className="cl-pub-section">
          <div className="cl-pub-container">
            <div style={{ marginBottom: 24 }}>
              <h2 className="cl-pub-h2">Operational Workflow</h2>
              <p className="cl-pub-sub">
                From initial draft to post-execution governance.
              </p>
            </div>
            <div className="cl-pub-flow-grid">
              {WORKFLOW_STEPS.map((item, idx) => (
                <div key={item.step} className="cl-pub-card">
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginBottom: 14,
                    }}
                  >
                    <span className="font-mono-meta" style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                      {item.step}
                    </span>
                    {idx < WORKFLOW_STEPS.length - 1 ? (
                      <ArrowRight size={14} style={{ color: "var(--cl-text-muted)" }} />
                    ) : (
                      <CheckCircle2 size={14} style={{ color: "var(--cl-success-text)" }} />
                    )}
                  </div>
                  <h3 className="cl-pub-h3">{item.title}</h3>
                  <p className="cl-pub-card-text">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Security highlights bar */}
        <section className="cl-pub-section" style={{ paddingTop: 0 }}>
          <div className="cl-pub-container">
            <div className="cl-pub-sec-bar">
              <div className="cl-pub-sec-items">
                {SECURITY_PILLARS.map(({ icon: Icon, label }) => (
                  <span key={label} className="cl-pub-sec-item">
                    <Icon size={15} strokeWidth={1.8} style={{ color: "var(--cl-primary)" }} />
                    <span>{label}</span>
                  </span>
                ))}
              </div>
              <Link
                href="/security"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 13,
                  fontWeight: 500,
                  whiteSpace: "nowrap",
                }}
              >
                Security Architecture <ArrowRight size={14} />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
