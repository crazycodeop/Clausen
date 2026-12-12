import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  GitBranch,
  Lock,
  Sparkles,
} from "lucide-react";

export const metadata = {
  title: "Configurable AI Contract Lifecycle Management",
  description:
    "Manage contracts from drafting and negotiation to approvals, e-signatures, renewals, and obligations—without rigid hardcoded workflows.",
};

const CAPABILITIES = [
  {
    icon: GitBranch,
    title: "Flexible Lifecycles",
    body: "Move contracts forward, backward, or reopen agreements at any stage. Separate business statuses from formal approvals and e-signatures.",
  },
  {
    icon: Sparkles,
    title: "Grounded AI Intelligence",
    body: "Extract metadata, evaluate agreements against custom legal playbooks, and query your contract repository with page-level citations.",
  },
  {
    icon: Lock,
    title: "Defense-in-Depth Isolation",
    body: "Composite tenant foreign keys, PostgreSQL Row-Level Security, Argon2id, TOTP MFA, and encrypted provider credentials.",
  },
];

export default function MarketingLandingPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "PactForge CLM",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    description:
      "AI-powered, multi-tenant Contract Lifecycle Management SaaS built for flexible legal workflows.",
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--accent-primary)] text-[var(--accent-foreground)]">
              <FileCheck2 className="h-4 w-4" />
            </span>
            <span className="text-sm tracking-tight">PactForge CLM</span>
          </Link>

          <nav className="flex items-center gap-6 text-sm text-[var(--text-secondary)]">
            <Link href="/security" className="hover:text-[var(--text-primary)]">
              Security
            </Link>
            <Link href="/login" className="hover:text-[var(--text-primary)]">
              Sign in
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-primary)] px-3.5 py-1.5 text-sm font-medium text-[var(--accent-foreground)] hover:bg-[var(--accent-primary-hover)] transition-colors"
            >
              Open Workspace
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-20">
        <div className="max-w-3xl">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-info)]" />
            Next-Generation Contract Lifecycle Management
          </div>
          <h1 className="text-4xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-5xl">
            Provide capabilities, not restrictions.
          </h1>
          <p className="mt-5 text-base leading-relaxed text-[var(--text-secondary)] sm:text-lg">
            PactForge is a configurable, AI-powered CLM platform built for legal,
            procurement, and finance teams. Design custom lifecycles, automate
            approvals optionally, track obligations, and retain full control of
            your AI and signature providers.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-md bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-medium text-[var(--accent-foreground)] hover:bg-[var(--accent-primary-hover)] transition-colors"
            >
              Launch Foundation Workspace
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/security"
              className="inline-flex items-center gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-elevated)] transition-colors"
            >
              Architecture & Security
            </Link>
          </div>
        </div>

        <section className="mt-16 grid gap-6 md:grid-cols-3">
          {CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <article
                key={cap.title}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6"
              >
                <div className="mb-4 flex h-9 w-9 items-center justify-center rounded-md bg-[var(--bg-surface-elevated)] text-[var(--accent-primary)]">
                  <Icon className="h-4 w-4" />
                </div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  {cap.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  {cap.body}
                </p>
              </article>
            );
          })}
        </section>

        <section className="mt-16 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8">
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            Engineered for commercial reliability
          </h2>
          <div className="mt-4 grid gap-3 text-sm text-[var(--text-secondary)] sm:grid-cols-2 lg:grid-cols-3">
            {[
              "Independent versioned document engine",
              "Direct presigned S3/R2 storage transfers",
              "Provider-independent e-signatures",
              "Hybrid pgvector + full-text RAG search",
              "Granular custom RBAC & resource ACLs",
              "Transactional outbox & immutable audit trail",
            ].map((item) => (
              <div key={item} className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--status-success)]" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
