"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound } from "lucide-react";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";
import { FormField } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/services/apiClient";

function ResetPasswordInner() {
  const searchParams = useSearchParams();
  const tokenFromUrl = searchParams.get("token") || "";

  const [token, setToken] = useState(tokenFromUrl);
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await apiRequest("/auth/reset-password", {
        method: "POST",
        skipAuth: true,
        organizationId: null,
        body: JSON.stringify({ token, new_password: newPassword }),
      });
      setDone(true);
    } catch (err) {
      setError(err.message || "Unable to reset password.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthSplitLayout>
      <div className="space-y-4">
        <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted/60 text-foreground">
          {done ? (
            <CheckCircle2 className="size-5 text-success" />
          ) : (
            <KeyRound className="size-4" />
          )}
        </div>
        <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">
          {done ? "Password updated" : "Choose a new password"}
        </h1>

        {error ? (
          <Alert variant="destructive">
            <AlertCircle className="size-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {done ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Your password has been updated and all prior sessions have been signed out.
            </p>
            <Button asChild size="lg" className="w-full">
              <Link href="/login">Sign In</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 pt-1">
            {!tokenFromUrl ? (
              <FormField label="Reset Token" htmlFor="reset-token">
                <Input
                  id="reset-token"
                  required
                  className="h-9"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste reset token"
                />
              </FormField>
            ) : null}
            <FormField
              label="New password"
              htmlFor="new-password"
              description="Minimum 10 characters."
            >
              <div className="relative">
                <Input
                  id="new-password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={10}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter a strong password"
                  className="h-9 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide input" : "Reveal input"}
                  title={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </FormField>
            <Button type="submit" size="lg" className="w-full" loading={loading}>
              Reset Password
            </Button>
          </form>
        )}
      </div>
    </AuthSplitLayout>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordInner />
    </Suspense>
  );
}
