import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";

export const metadata = {
  title: "Security & Multi-Tenant Architecture",
  description:
    "Learn how PactForge CLM enforces cryptographic credential isolation, PostgreSQL Row-Level Security, Argon2id hashing, and TOTP MFA.",
};

const CONTROLS = [
  {
    title: "Four-Layer Tenant Isolation",
    detail:
      "Every workspace request derives tenant membership server-side, scopes repository queries, enforces composite (organization_id, id) foreign keys, and applies transaction-local PostgreSQL Row-Level Security.",
  },
  {
    title: "Cryptographic Authentication",
    detail:
      "Passwords are hashed with Argon2id. Sessions use short-lived JWT access tokens paired with rotating opaque refresh tokens and reuse detection, backed by TOTP MFA and single-use recovery codes.",
  },
  {
    title: "Envelope-Encrypted Integration Vault",
    detail:
      "Tenant-owned AI, signature, and webhook credentials are encrypted at rest with AES-256-GCM using per-record nonces and tenant-bound Associated Authenticated Data.",
  },
  {
    title: "Zero Ephemeral Document Storage",
    detail:
      "Files upload directly to private S3-compatible object storage via short-lived presigned URLs with SHA-256 integrity checksums and document-level access controls.",
  },
];

export default function SecurityPage() {
  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <div className="mx-auto max-w-4xl px-6 py-16">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to overview
        </Link>

        <div className="mt-8 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-md bg-[var(--bg-surface-elevated)] text-[var(--status-info)]">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">
              Security & Tenant Isolation
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Built for strict enterprise data boundaries from day one.
            </p>
          </div>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2">
          {CONTROLS.map((ctrl) => (
            <section
              key={ctrl.title}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6"
            >
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {ctrl.title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                {ctrl.detail}
              </p>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
