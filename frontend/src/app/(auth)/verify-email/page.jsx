"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, MailCheck, XCircle } from "lucide-react";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/services/apiClient";

function VerifyEmailInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [status, setStatus] = useState(token ? "verifying" : "idle");
  const [message, setMessage] = useState("");
  const [resendEmail, setResendEmail] = useState("");

  useEffect(() => {
    if (!token) return;
    let active = true;
    apiRequest("/auth/verify-email", {
      method: "POST",
      skipAuth: true,
      organizationId: null,
      body: JSON.stringify({ token }),
    })
      .then((user) => {
        if (!active) return;
        setStatus("verified");
        setMessage(`Email ${user.email} is verified. You can now sign in.`);
      })
      .catch((err) => {
        if (!active) return;
        setStatus("error");
        setMessage(err.message || "Verification link is invalid or expired.");
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function handleResend(e) {
    e.preventDefault();
    try {
      await apiRequest("/auth/resend-verification", {
        method: "POST",
        skipAuth: true,
        organizationId: null,
        body: JSON.stringify({ email: resendEmail }),
      });
      setMessage("If that account is unverified, a fresh email has been sent.");
    } catch (err) {
      setMessage(err.message || "Unable to resend verification.");
    }
  }

  return (
    <AuthSplitLayout>
      <div className="space-y-4">
        <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted/60">
          {status === "verified" ? (
            <CheckCircle2 className="size-5 text-success" />
          ) : status === "error" ? (
            <XCircle className="size-5 text-destructive" />
          ) : (
            <MailCheck className="size-5 text-foreground" />
          )}
        </div>

        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">
            {status === "verified"
              ? "Email verified"
              : status === "error"
                ? "Verification failed"
                : "Email verification"}
          </h1>

          <p className="text-sm text-muted-foreground">
            {status === "verifying"
              ? "Confirming your verification link..."
              : message || "Enter your work email to request a new verification link."}
          </p>
        </div>

        {status === "verified" ? (
          <Button asChild size="lg" className="w-full">
            <Link href="/login">Sign In</Link>
          </Button>
        ) : (
          <form onSubmit={handleResend} className="space-y-3 pt-1">
            <FormField label="Work email" htmlFor="resend-email">
              <Input
                id="resend-email"
                type="email"
                required
                className="h-9"
                value={resendEmail}
                onChange={(e) => setResendEmail(e.target.value)}
                placeholder="counsel@company.com"
              />
            </FormField>
            <Button type="submit" variant="secondary" size="lg" className="w-full">
              Resend Verification Email
            </Button>
          </form>
        )}
      </div>
    </AuthSplitLayout>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyEmailInner />
    </Suspense>
  );
}
