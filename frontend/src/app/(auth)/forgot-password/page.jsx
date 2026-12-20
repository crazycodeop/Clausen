"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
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
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Reset password
          </h1>
          <p className="text-[13px] text-muted-foreground">
            {submitted
              ? "If an account matches that email, a reset link valid for 30 minutes has been sent."
              : "Enter your work email to receive a reset link."}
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
