"use client";

import Link from "next/link";
import { ClausenLogo } from "@/components/brand-mark";

/**
 * Minimal split authentication layout on layered warm-neutral surfaces.
 */
export function AuthSplitLayout({ children }) {
  return (
    <main className="ambient-surface min-h-dvh">
      <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        {/* Form column */}
        <div className="flex flex-col justify-between px-6 py-7 sm:px-12 lg:px-16">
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

          <div className="mx-auto my-auto w-full max-w-[360px] py-8">
            {children}
          </div>

          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Clausen</span>
            <Link href="/security" className="transition-colors hover:text-foreground">
              Security
            </Link>
          </div>
        </div>

        {/* Calm tonal side panel (no duplicate logo, no marketing paragraphs) */}
        <div className="hidden flex-col justify-center border-l border-border bg-sidebar px-14 py-12 lg:flex">
          <div className="mx-auto w-full max-w-sm space-y-6">
            <div className="space-y-2">
              <p className="text-base font-medium tracking-tight text-foreground">
                Contract workspace
              </p>
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                Agreements, counterparties, approvals, and execution records for your organization.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-6 border-t border-border pt-5 text-xs">
              <div className="space-y-1">
                <div className="font-medium text-foreground">Access control</div>
                <div className="text-muted-foreground">Scoped roles and MFA</div>
              </div>
              <div className="space-y-1">
                <div className="font-medium text-foreground">Audit trail</div>
                <div className="text-muted-foreground">Versioned activity log</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
