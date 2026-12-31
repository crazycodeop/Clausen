import Link from "next/link";
import { ArrowLeft, Database, FileCheck2, KeyRound, ShieldCheck } from "lucide-react";
import { PublicFooter, PublicHeader } from "@/components/layout/PublicChrome";

export const metadata = {
  title: "Security Architecture — Clausen",
  description:
    "How Clausen protects organization contracts, external parties, credentials, and audit records.",
};

const CONTROLS = [
  {
    icon: Database,
    title: "Tenant isolation",
    detail:
      "Each organization operates inside isolated database boundaries with PostgreSQL row-level security enforced on every query.",
  },
  {
    icon: ShieldCheck,
    title: "Access control",
    detail:
      "Role-based permissions, contract assignment scoping, optional authenticator 2FA, recovery codes, and session revocation.",
  },
  {
    icon: KeyRound,
    title: "Encrypted credentials",
    detail:
      "Integration keys for AI, DocuSign JWT, and webhook providers are encrypted at rest and masked after save.",
  },
  {
    icon: FileCheck2,
    title: "Audit trail",
    detail:
      "Versioned document storage with checksum verification, OTP-gated external signing links, and append-only activity logs.",
  },
];

export default function SecurityPage() {
  return (
    <div className="cl-pub-shell">
      <PublicHeader />

      <main style={{ flex: 1 }}>
        <section className="cl-pub-section">
          <div className="cl-pub-container">
            <Link
              href="/"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 12.5,
                color: "var(--cl-text-muted)",
                marginBottom: 20,
              }}
            >
              <ArrowLeft size={14} />
              Back to Home
            </Link>

            <div style={{ marginBottom: 28 }}>
              <h1 className="cl-pub-h2" style={{ fontSize: 30, lineHeight: 1.2 }}>
                Security Architecture
              </h1>
              <p className="cl-pub-sub" style={{ maxWidth: 620 }}>
                How Clausen protects organization contracts, credentials, and audit records.
              </p>
            </div>

            <div className="cl-pub-sec-grid">
              {CONTROLS.map(({ icon: Icon, title, detail }) => (
                <div key={title} className="cl-pub-card" style={{ padding: 24 }}>
                  <div className="cl-pub-icon-box">
                    <Icon size={17} strokeWidth={1.8} />
                  </div>
                  <h2 className="cl-pub-h3" style={{ fontSize: 15 }}>
                    {title}
                  </h2>
                  <p className="cl-pub-card-text">{detail}</p>
                </div>
              ))}
            </div>

            <div className="cl-pub-sec-bar" style={{ marginTop: 20 }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 12, minWidth: 0 }}>
                <div className="cl-pub-icon-box" style={{ marginBottom: 0, flexShrink: 0 }}>
                  <Database size={16} strokeWidth={1.8} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: "var(--cl-text)" }}>
                    Dedicated single-client workspace architecture
                  </div>
                  <div style={{ fontSize: 13, color: "var(--cl-text-secondary)", marginTop: 2 }}>
                    Public self-signup is disabled. Accounts are provisioned by organization
                    administrators with strict row-level security isolation.
                  </div>
                </div>
              </div>
              <span className="cl-pub-status-chip font-mono-meta" style={{ flexShrink: 0 }}>
                RLS-ENFORCED
              </span>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
