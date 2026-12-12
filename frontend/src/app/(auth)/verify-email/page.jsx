"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, MailCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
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
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] px-4">
      <div className="w-full max-w-sm rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center space-y-4">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-surface-elevated)]">
          {status === "verified" ? (
            <CheckCircle2 className="h-5 w-5 text-[var(--status-success)]" />
          ) : status === "error" ? (
            <XCircle className="h-5 w-5 text-[var(--status-danger)]" />
          ) : (
            <MailCheck className="h-5 w-5 text-[var(--accent-primary)]" />
          )}
        </div>

        <h1 className="text-lg font-semibold text-[var(--text-primary)]">
          {status === "verified"
            ? "Email Verified"
            : status === "error"
              ? "Verification Failed"
              : "Email Verification"}
        </h1>

        <p className="text-xs text-[var(--text-secondary)]">
          {status === "verifying"
            ? "Confirming your verification token..."
            : message || "Enter your email to request a new verification link."}
        </p>

        {status === "verified" ? (
          <Link
            href="/login"
            className="inline-flex h-9 w-full items-center justify-center rounded-md bg-[var(--accent-primary)] text-sm font-medium text-[var(--accent-foreground)]"
          >
            Sign In
          </Link>
        ) : (
          <form onSubmit={handleResend} className="space-y-3 text-left">
            <Input
              type="email"
              required
              value={resendEmail}
              onChange={(e) => setResendEmail(e.target.value)}
              placeholder="counsel@company.com"
            />
            <Button type="submit" variant="secondary" className="w-full">
              Resend Verification Email
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyEmailInner />
    </Suspense>
  );
}
