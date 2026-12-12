"use client";

import { useState } from "react";
import Link from "next/link";
import { Building2, CheckCircle2, FileCheck2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { apiRequest } from "@/services/apiClient";

export default function RegisterPage() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState(null);

  async function handleRegister(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await apiRequest("/auth/register", {
        method: "POST",
        skipAuth: true,
        organizationId: null,
        body: JSON.stringify({
          full_name: fullName,
          email,
          password,
          organization_name: organizationName || null,
        }),
      });
      setCreated(res);
    } catch (err) {
      setError(err.message || "Registration failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-4 py-12">
      <div className="w-full max-w-md rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <div className="mb-5 flex items-center gap-2 font-semibold">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--accent-primary)] text-[var(--accent-foreground)]">
            <FileCheck2 className="h-4 w-4" />
          </span>
          <span className="text-sm">PactForge CLM</span>
        </div>

        {created ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-[var(--status-success)]">
              <CheckCircle2 className="h-5 w-5" />
              <h1 className="text-lg font-semibold text-[var(--text-primary)]">
                Verify your email address
              </h1>
            </div>
            <p className="text-sm text-[var(--text-secondary)]">
              We sent a verification link to{" "}
              <span className="font-medium text-[var(--text-primary)]">
                {created.user.email}
              </span>
              . Open Mailpit at{" "}
              <code className="font-mono-meta text-xs">localhost:8025</code> in
              local development to complete verification before signing in.
            </p>
            <Link
              href="/login"
              className="inline-flex h-9 w-full items-center justify-center rounded-md bg-[var(--accent-primary)] text-sm font-medium text-[var(--accent-foreground)] hover:bg-[var(--accent-primary-hover)]"
            >
              Proceed to Sign In
            </Link>
          </div>
        ) : (
          <>
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">
              Create your CLM workspace
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Start with an isolated tenant workspace, configurable statuses, and
              role-based permissions.
            </p>

            {error ? (
              <div
                role="alert"
                className="mt-4 rounded-md border border-[var(--status-danger)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger)]"
              >
                {error}
              </div>
            ) : null}

            <form className="mt-5 space-y-3.5" onSubmit={handleRegister}>
              <div>
                <label
                  htmlFor="full-name"
                  className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Full name
                </label>
                <Input
                  id="full-name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Priya Sharma"
                />
              </div>
              <div>
                <label
                  htmlFor="reg-email"
                  className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Work email
                </label>
                <Input
                  id="reg-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="priya@acme.legal"
                />
              </div>
              <div>
                <label
                  htmlFor="org-name"
                  className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Organization name
                </label>
                <Input
                  id="org-name"
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  placeholder="Acme Legal Ops"
                />
              </div>
              <div>
                <label
                  htmlFor="reg-password"
                  className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Password (min 10 chars)
                </label>
                <Input
                  id="reg-password"
                  type="password"
                  required
                  minLength={10}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Use a unique passphrase"
                />
              </div>

              <Button type="submit" className="w-full" loading={loading}>
                <Building2 className="h-3.5 w-3.5" />
                Create Account & Workspace
              </Button>
            </form>

            <p className="mt-5 border-t border-[var(--border-subtle)] pt-4 text-center text-xs text-[var(--text-secondary)]">
              Already have an account?{" "}
              <Link href="/login" className="font-medium text-[var(--accent-primary)] hover:underline">
                Sign in
              </Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
