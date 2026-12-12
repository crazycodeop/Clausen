import Link from "next/link";
import { ArrowLeft, FileCheck2, Lock } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Input } from "@/components/ui/Input";

export const metadata = {
  title: "Sign In",
  robots: { index: false, follow: false },
};

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-4 py-12">
      <div className="w-full max-w-sm rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--accent-primary)] text-[var(--accent-foreground)]">
              <FileCheck2 className="h-4 w-4" />
            </span>
            <span className="text-sm">PactForge CLM</span>
          </div>
          <Badge tone="info" dot>
            Phase 2 Auth
          </Badge>
        </div>

        <h1 className="text-lg font-semibold text-[var(--text-primary)]">
          Sign in to your workspace
        </h1>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Argon2id authentication, rotating sessions, and TOTP MFA will be wired
          in Phase 2.
        </p>

        <form className="mt-5 space-y-3.5" action="/dashboard">
          <div>
            <label
              htmlFor="email"
              className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
            >
              Work email
            </label>
            <Input
              id="email"
              type="email"
              placeholder="counsel@company.com"
              disabled
            />
          </div>
          <div>
            <label
              htmlFor="password"
              className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
            >
              Password
            </label>
            <Input
              id="password"
              type="password"
              placeholder="••••••••••••"
              disabled
            />
          </div>

          <Link
            href="/dashboard"
            className="mt-2 inline-flex h-9 w-full items-center justify-center gap-2 rounded-md bg-[var(--accent-primary)] px-3.5 text-sm font-medium text-[var(--accent-foreground)] hover:bg-[var(--accent-primary-hover)] transition-colors"
          >
            <Lock className="h-3.5 w-3.5" />
            Enter Foundation Workspace
          </Link>
        </form>

        <div className="mt-5 border-t border-[var(--border-subtle)] pt-4 text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3 w-3" />
            Back to marketing site
          </Link>
        </div>
      </div>
    </div>
  );
}
