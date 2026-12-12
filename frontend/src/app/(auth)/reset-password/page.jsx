"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { apiRequest } from "@/services/apiClient";

function ResetPasswordInner() {
  const searchParams = useSearchParams();
  const tokenFromUrl = searchParams.get("token") || "";

  const [token, setToken] = useState(tokenFromUrl);
  const [newPassword, setNewPassword] = useState("");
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
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] px-4">
      <div className="w-full max-w-sm rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 space-y-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-[var(--bg-surface-elevated)] text-[var(--accent-primary)]">
          {done ? <CheckCircle2 className="h-5 w-5 text-[var(--status-success)]" /> : <KeyRound className="h-4 w-4" />}
        </div>
        <h1 className="text-lg font-semibold text-[var(--text-primary)]">
          {done ? "Password Updated" : "Choose a new password"}
        </h1>

        {error ? (
          <div className="rounded-md border border-[var(--status-danger)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger)]">
            {error}
          </div>
        ) : null}

        {done ? (
          <div className="space-y-4">
            <p className="text-xs text-[var(--text-secondary)]">
              Your password has been updated and all prior sessions have been signed out.
            </p>
            <Link
              href="/login"
              className="inline-flex h-9 w-full items-center justify-center rounded-md bg-[var(--accent-primary)] text-sm font-medium text-[var(--accent-foreground)]"
            >
              Sign In
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            {!tokenFromUrl ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Reset Token
                </label>
                <Input
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste token"
                />
              </div>
            ) : null}
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                New Password (min 10 chars)
              </label>
              <Input
                type="password"
                required
                minLength={10}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter a strong passphrase"
              />
            </div>
            <Button type="submit" className="w-full" loading={loading}>
              Reset Password
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordInner />
    </Suspense>
  );
}
