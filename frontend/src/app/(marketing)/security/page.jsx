import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ClausenLogo } from "@/components/brand-mark";

export const metadata = {
  description:
    "How Clausen protects organization contracts, counterparties, credentials, and audit records.",
};

const CONTROLS = [
  {
    title: "Tenant isolation",
    detail:
      "Each organization operates inside isolated database boundaries with row level security enforced on every query.",
  },
  {
    title: "Access control",
    detail:
      "Role based permissions, department scoping, authenticator MFA, recovery codes, and session revocation.",
  },
  {
    title: "Encrypted credentials",
    detail:
      "Integration keys for AI, signature, and webhook providers are encrypted at rest and masked after save.",
  },
  {
    title: "Audit trail",
    detail:
      "Versioned document storage with checksum verification, scoped review links, and append only activity logs.",
  },
];

export default function SecurityPage() {
  return (
    <div className="ambient-surface min-h-screen text-foreground">
      <header className="border-b border-border/80 bg-background/92">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="inline-flex">
            <ClausenLogo wordmarkClassName="h-[22px] w-auto" />
          </Link>
          <Link
            href="/login"
            className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          Back
        </Link>

        <div className="mt-6 space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Security
          </h1>
          <p className="text-[13px] text-muted-foreground">
            Data isolation, access controls, and auditability built into Clausen.
          </p>
        </div>

        <div className="mt-10 grid overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-2 sm:divide-x">
          {CONTROLS.map((ctrl, idx) => (
            <div
              key={ctrl.title}
              className={`space-y-1.5 p-6 ${idx < 2 ? "border-b border-border" : ""}`}
            >
              <h2 className="text-sm font-medium text-foreground">{ctrl.title}</h2>
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                {ctrl.detail}
              </p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
