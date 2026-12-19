"use client";

import Link from "next/link";
import { ClausenLogo } from "@/components/brand-mark";
import { Separator } from "@/components/ui/separator";

/**
 * Auth split layout adapted from Studio Admin (MIT License) auth/v2/layout.tsx.
 * Uses a calm neutral rounded-3xl panel on light mode (no harsh black wall) and
 * the official supplied Clausen logo asset.
 */
export function AuthSplitLayout({ children }) {
  return (
    <main className="min-h-dvh bg-background">
      <div className="grid min-h-dvh p-2 lg:grid-cols-2">
        {/* Form column */}
        <div className="relative flex flex-col justify-between px-6 py-8 sm:px-12 lg:px-16">
          <div className="flex items-center justify-between">
            <Link href="/" className="inline-flex">
              <ClausenLogo wordmarkClassName="h-6 w-auto" />
            </Link>
            <Link
              href="/"
              className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Overview
            </Link>
          </div>

          <div className="mx-auto my-auto w-full max-w-[380px] py-8">
            {children}
          </div>

          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Authorized organization access</span>
            <Link href="/security" className="transition-colors hover:text-foreground">
              Security
            </Link>
          </div>
        </div>

        {/* Studio Admin v2 Rounded Feature Panel (Calm Neutral Light Surface) */}
        <div className="relative hidden h-full flex-col justify-between rounded-3xl border bg-muted/60 p-10 lg:flex dark:bg-card">
          <div className="space-y-2">
            <ClausenLogo wordmarkClassName="h-7 w-auto" />
            <p className="max-w-md pt-2 text-sm leading-relaxed text-muted-foreground">
              Draft. Negotiate. Approve. Execute. Govern every commercial agreement from one structured enterprise workspace.
            </p>
          </div>

          <div className="space-y-6">
            <div className="rounded-2xl border bg-background p-6 shadow-xs">
              <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Contract Lifecycle Platform
              </div>
              <h2 className="mt-2 text-2xl font-medium tracking-tight text-foreground">
                Built for legal, procurement, and finance clarity.
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Centralize contract drafting, counterparty records, multi-stage approvals, digital execution, and post-signature obligations with complete auditability.
              </p>
            </div>

            <div className="flex items-stretch justify-between gap-4">
              <div className="flex-1 space-y-1">
                <h3 className="text-sm font-medium text-foreground">
                  Structured workflows
                </h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Configure stages, approval gates, and renewal notice rules to fit your team.
                </p>
              </div>
              <Separator orientation="vertical" className="mx-1 h-auto!" />
              <div className="flex-1 space-y-1">
                <h3 className="text-sm font-medium text-foreground">
                  Protected governance
                </h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Organization-isolated records, granular roles, and multi-factor access control.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
