"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

function AcceptInvitationInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { isAuthenticated, refreshSession, switchOrganization } = useAuth();
  const [token, setToken] = useState(searchParams.get("token") || "");
  const [error, setError] = useState("");
  const [acceptedOrg, setAcceptedOrg] = useState(null);
  const [loading, setLoading] = useState(false);

  async function handleAccept(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const workspace = await apiRequest("/invitations/accept", {
        method: "POST",
        organizationId: null,
        body: JSON.stringify({ token }),
      });
      setAcceptedOrg(workspace);
      await refreshSession();
      switchOrganization(workspace.id);
    } catch (err) {
      setError(err.message || "Unable to accept invitation.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] px-4">
      <div className="w-full max-w-md rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 space-y-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[var(--bg-surface-elevated)] text-[var(--accent-primary)]">
          {acceptedOrg ? (
            <CheckCircle2 className="h-5 w-5 text-[var(--status-success)]" />
          ) : (
            <Building2 className="h-4 w-4" />
          )}
        </div>
        <h1 className="text-lg font-semibold text-[var(--text-primary)]">
          {acceptedOrg ? `Joined ${acceptedOrg.name}` : "Accept Workspace Invitation"}
        </h1>

        {error ? (
          <div className="rounded-md border border-[var(--status-danger)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger)]">
            {error}
          </div>
        ) : null}

        {acceptedOrg ? (
          <Button className="w-full" onClick={() => router.push("/dashboard")}>
            Open Workspace Dashboard
          </Button>
        ) : !isAuthenticated ? (
          <div className="space-y-3 text-xs text-[var(--text-secondary)]">
            <p>
              Sign in or create an account with the invited email address, then
              accept this invitation.
            </p>
            <div className="flex gap-2">
              <Link
                href="/login"
                className="inline-flex h-9 flex-1 items-center justify-center rounded-md bg-[var(--accent-primary)] text-sm font-medium text-[var(--accent-foreground)]"
              >
                Sign In
              </Link>
              <Link
                href="/register"
                className="inline-flex h-9 flex-1 items-center justify-center rounded-md border border-[var(--border-strong)] text-sm font-medium"
              >
                Register
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleAccept} className="space-y-3">
            <Input
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Invitation token"
              className="font-mono-meta text-xs"
            />
            <Button type="submit" className="w-full" loading={loading}>
              Accept Invitation
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function AcceptInvitationPage() {
  return (
    <Suspense fallback={null}>
      <AcceptInvitationInner />
    </Suspense>
  );
}
