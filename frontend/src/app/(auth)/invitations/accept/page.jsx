"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, Building2, CheckCircle2 } from "lucide-react";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";
import { FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
    <AuthSplitLayout>
      <div className="space-y-4">
        <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted/60 text-foreground">
          {acceptedOrg ? (
            <CheckCircle2 className="size-5 text-success" />
          ) : (
            <Building2 className="size-4" />
          )}
        </div>
        <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">
          {acceptedOrg ? `Joined ${acceptedOrg.name}` : "Accept workspace invitation"}
        </h1>

        {error ? (
          <Alert variant="destructive">
            <AlertCircle className="size-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {acceptedOrg ? (
          <Button size="lg" className="w-full" onClick={() => router.push("/dashboard")}>
            Open Workspace Dashboard
          </Button>
        ) : !isAuthenticated ? (
          <div className="space-y-4 text-sm text-muted-foreground">
            <p>
              Sign in or create an account with the invited email address, then accept this invitation.
            </p>
            <div className="flex gap-2.5">
              <Button asChild size="lg" className="flex-1">
                <Link href="/login">Sign In</Link>
              </Button>
              <Button asChild variant="outline" size="lg" className="flex-1">
                <Link href="/register">Register</Link>
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleAccept} className="space-y-4">
            <FormField label="Invitation token" htmlFor="invite-token">
              <Input
                id="invite-token"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste invitation token"
                className="h-9 font-mono-meta text-xs"
              />
            </FormField>
            <Button type="submit" size="lg" className="w-full" loading={loading}>
              Accept Invitation
            </Button>
          </form>
        )}
      </div>
    </AuthSplitLayout>
  );
}

export default function AcceptInvitationPage() {
  return (
    <Suspense fallback={null}>
      <AcceptInvitationInner />
    </Suspense>
  );
}
