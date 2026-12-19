import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { ClausenLogo } from "@/components/brand-mark";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = {
  title: "Security & Governance",
  description:
    "How Clausen protects organization contracts, counterparties, credentials, and audit records across multi-tenant workspaces.",
};

const CONTROLS = [
  {
    title: "Strict Tenant Isolation",
    detail:
      "Every organization workspace operates within isolated data boundaries enforced across the platform, ensuring zero cross-organization data visibility.",
  },
  {
    title: "Access & Session Governance",
    detail:
      "Organization-scoped roles, fine-grained resource permissions, multi-factor authenticator verification, single-use recovery codes, and active session revocation.",
  },
  {
    title: "Protected Integration Credentials",
    detail:
      "Workspace credentials for signature, AI, and outbound event providers are encrypted at rest and never exposed in plaintext after configuration.",
  },
  {
    title: "Tamper-Evident Audit & Storage",
    detail:
      "Direct encrypted document uploads with integrity verification, controlled external review links, and an append-only audit trail across every contract action.",
  },
];

export default function SecurityPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-15 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="inline-flex">
            <ClausenLogo markClassName="size-7" />
          </Link>
          <Link
            href="/login"
            className="text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Sign in
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-6 py-14">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          Back to overview
        </Link>

        <div className="mt-7 flex items-center gap-3.5">
          <span className="flex size-10 items-center justify-center rounded-[8px] border border-brand-border bg-brand-accent-muted text-primary">
            <ShieldCheck className="size-5" strokeWidth={1.75} />
          </span>
          <div>
            <h1 className="text-[26px] font-semibold tracking-[-0.025em]">
              Security & Governance
            </h1>
            <p className="mt-0.5 text-[13.5px] text-muted-foreground">
              Designed for enterprise legal and compliance requirements.
            </p>
          </div>
        </div>

        <div className="mt-9 grid gap-5 sm:grid-cols-2">
          {CONTROLS.map((ctrl) => (
            <Card key={ctrl.title} className="gap-2">
              <CardHeader className="pb-0">
                <CardTitle>{ctrl.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <CardDescription>{ctrl.detail}</CardDescription>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
