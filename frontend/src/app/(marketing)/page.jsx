import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { ClausenLogo } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";

export const metadata = {
  description:
    "Clausen helps legal, procurement, and finance teams manage contracts, counterparties, approvals, signatures, renewals, and obligations.",
};

const AREAS = [
  {
    title: "Contracts & documents",
    body: "Versioned agreements, inline PDF preview, redline comparison, and structured metadata.",
  },
  {
    title: "Approvals & signatures",
    body: "Configurable review workflows, threaded comments, external review links, and execution tracking.",
  },
  {
    title: "Governance & renewals",
    body: "Counterparty directory, scoped permissions, renewal reminders, obligations, and audit logs.",
  },
];

const CAPABILITIES = [
  "Document versioning and diffing",
  "Counterparty directory and signatories",
  "Sequential and parallel approvals",
  "Signature requests and archival",
  "Renewal dates and obligations",
  "Integrations, webhooks, and exports",
];

export default function MarketingLandingPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Clausen",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    description:
      "Contract management workspace for legal, procurement, and finance teams.",
  };

  return (
    <div className="ambient-surface min-h-screen text-foreground">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/92">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="inline-flex">
            <ClausenLogo wordmarkClassName="h-[22px] w-auto" />
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3">
            <Button asChild variant="ghost" size="sm">
              <Link href="/security">Security</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/dashboard">
                Open workspace
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-24">
        <div className="max-w-2xl">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Manage contracts from draft to renewal.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">
            One workspace for agreements, counterparties, approvals, digital execution, and obligation tracking.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button asChild size="lg">
              <Link href="/login">
                Sign in
                <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/register">Create workspace</Link>
            </Button>
          </div>
        </div>

        <section className="mt-20 grid gap-8 border-t border-border pt-12 md:grid-cols-3">
          {AREAS.map((area) => (
            <div key={area.title} className="space-y-1.5">
              <h2 className="text-sm font-medium text-foreground">{area.title}</h2>
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                {area.body}
              </p>
            </div>
          ))}
        </section>

        <section className="mt-14 rounded-lg border border-border bg-card p-6 sm:p-8">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-medium text-foreground">
              Included across every workspace
            </h2>
            <Button asChild variant="link" size="sm" className="px-0">
              <Link href="/security">
                Security details
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </div>
          <div className="mt-5 grid gap-3 text-[13px] text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
            {CAPABILITIES.map((item) => (
              <div key={item} className="flex items-center gap-2">
                <Check className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
