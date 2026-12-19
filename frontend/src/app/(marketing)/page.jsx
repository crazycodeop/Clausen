import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  GitBranch,
  PenLine,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { ClausenLogo } from "@/components/brand-mark";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = {
  title: "Enterprise Contract Lifecycle Management",
  description:
    "Clausen helps legal, procurement, and finance teams manage contracts from drafting and negotiation to approvals, digital execution, renewals, and obligations.",
};

const CAPABILITIES = [
  {
    icon: GitBranch,
    title: "Configurable Lifecycles",
    body: "Adapt contract stages, approval routing, and amendments to match how your legal, procurement, and finance teams operate.",
  },
  {
    icon: Sparkles,
    title: "Grounded Contract Intelligence",
    body: "Extract key commercial terms, check agreements against legal playbooks, and review every finding with page-level citations.",
  },
  {
    icon: ShieldCheck,
    title: "Enterprise Governance",
    body: "Isolated organization workspaces, granular role permissions, multi-factor verification, and immutable audit trails.",
  },
];

const WORKFLOW_PILLARS = [
  "Versioned documents with redline comparisons",
  "Counterparty directory & authorized signatories",
  "Sequential and parallel approval routing",
  "Digital signatures with completion records",
  "Automated renewal alerts & obligations",
  "Integrations, webhooks & scheduled exports",
];

export default function MarketingLandingPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Clausen",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    description:
      "Enterprise contract lifecycle management software for legal, procurement, and finance teams.",
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <header className="sticky top-0 z-30 border-b bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="inline-flex">
            <ClausenLogo wordmarkClassName="h-[22px] w-auto" />
          </Link>

          <nav className="flex items-center gap-2 sm:gap-4">
            <Button asChild variant="ghost" size="sm">
              <Link href="/security">Security</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/dashboard">
                Open Workspace
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="grid gap-12 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
          <div>
            <StatusBadge tone="neutral" dot className="mb-5 h-6 px-2.5">
              Contract Lifecycle Management
            </StatusBadge>
            <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight text-foreground sm:text-5xl">
              Contract operations built for enterprise clarity.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground">
              Clausen brings authoring, counterparty management, structured approvals, digital execution, and obligation governance into one cohesive workspace for legal, procurement, and finance teams.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button asChild size="lg">
                <Link href="/login">
                  Sign in to Workspace
                  <ArrowRight className="size-4" />
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg">
                <Link href="/register">Create Organization</Link>
              </Button>
            </div>
          </div>

          <Card className="bg-linear-to-t from-primary/5 to-card shadow-xs">
            <CardHeader className="border-b pb-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium uppercase tracking-wider text-muted-foreground">
                  End-to-End Lifecycle
                </CardTitle>
                <StatusBadge tone="neutral">Unified Suite</StatusBadge>
              </div>
            </CardHeader>
            <CardContent className="divide-y p-2">
              {[
                {
                  icon: PenLine,
                  title: "Authoring & Execution",
                  meta: "Templates, clause library, redlines & e-signatures",
                },
                {
                  icon: GitBranch,
                  title: "Configurable Routing",
                  meta: "Conditional workflows and sequential/parallel approvals",
                },
                {
                  icon: CalendarClock,
                  title: "Renewals & Obligations",
                  meta: "Proactive notice deadlines and deliverable ownership",
                },
              ].map((row) => {
                const Icon = row.icon;
                return (
                  <div
                    key={row.title}
                    className="flex items-start gap-3.5 rounded-lg p-3.5 transition-colors hover:bg-muted/50"
                  >
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border bg-muted text-foreground">
                      <Icon className="size-4" strokeWidth={1.75} />
                    </span>
                    <div>
                      <div className="text-sm font-medium text-foreground">
                        {row.title}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {row.meta}
                      </div>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>

        <section className="mt-16 grid gap-4 md:grid-cols-3">
          {CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <Card key={cap.title}>
                <CardHeader>
                  <div className="mb-2 flex size-8 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
                    <Icon className="size-4" strokeWidth={1.75} />
                  </div>
                  <CardTitle>{cap.title}</CardTitle>
                </CardHeader>
                <CardContent className="pt-0">
                  <CardDescription>{cap.body}</CardDescription>
                </CardContent>
              </Card>
            );
          })}
        </section>

        <Card className="mt-10">
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle>Built for legal, procurement, and commercial teams</CardTitle>
            <Button asChild variant="link" size="sm">
              <Link href="/security">
                Review Security & Governance
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="grid gap-3 pt-0 text-sm text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
            {WORKFLOW_PILLARS.map((item) => (
              <div key={item} className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                <span>{item}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
