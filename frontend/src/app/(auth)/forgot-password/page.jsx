"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, KeyRound } from "lucide-react";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/services/apiClient";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    try {
      await apiRequest("/auth/forgot-password", {
        method: "POST",
        skipAuth: true,
        organizationId: null,
        body: JSON.stringify({ email }),
      });
      setSubmitted(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthSplitLayout>
      <div className="space-y-4">
        <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted/60 text-foreground">
          <KeyRound className="size-4" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">
            Reset your password
          </h1>
          <p className="text-sm text-muted-foreground">
            {submitted
              ? "If an account exists for that email, a single-use reset link valid for 30 minutes has been sent."
              : "Enter your work email and we will send you a link to choose a new password."}
          </p>
        </div>

        {!submitted ? (
          <form onSubmit={handleSubmit} className="space-y-4 pt-2">
            <FormField label="Work email" htmlFor="reset-email">
              <Input
                id="reset-email"
                type="email"
                required
                className="h-9"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="counsel@company.com"
              />
            </FormField>
            <Button type="submit" size="lg" className="w-full" loading={loading}>
              Send Reset Link
            </Button>
          </form>
        ) : null}

        <div className="border-t border-border pt-4 text-center">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" />
            Back to Sign In
          </Link>
        </div>
      </div>
    </AuthSplitLayout>
  );
}
