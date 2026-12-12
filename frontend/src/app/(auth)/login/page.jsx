"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, FileCheck2, Lock, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function LoginPage() {
  const router = useRouter();
  const { completeAuthSession } = useAuth();
  const { notify } = useToast();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaChallengeToken, setMfaChallengeToken] = useState(null);
  const [mfaCode, setMfaCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handlePasswordLogin(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const data = await apiRequest("/auth/login", {
        method: "POST",
        skipAuth: true,
        organizationId: null,
        body: JSON.stringify({ email, password }),
      });

      if (data.status === "mfa_required") {
        setMfaChallengeToken(data.mfa_challenge_token);
        notify({
          title: "Two-factor verification required",
          description: "Enter the 6-digit code from your authenticator app.",
          tone: "info",
        });
      } else {
        completeAuthSession(data);
        notify({ title: "Signed in", tone: "success" });
        router.push("/dashboard");
      }
    } catch (err) {
      setError(err.message || "Unable to sign in.");
    } finally {
      setLoading(false);
    }
  }

  async function handleMfaVerify(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const data = await apiRequest("/auth/mfa/verify", {
        method: "POST",
        skipAuth: true,
        organizationId: null,
        body: JSON.stringify({
          mfa_challenge_token: mfaChallengeToken,
          code: mfaCode.trim(),
        }),
      });
      completeAuthSession(data);
      notify({ title: "MFA verified", tone: "success" });
      router.push("/dashboard");
    } catch (err) {
      setError(err.message || "Invalid verification code.");
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleOAuth() {
    setError("");
    try {
      const res = await apiRequest("/auth/oauth/google/start", {
        method: "GET",
        skipAuth: true,
        organizationId: null,
      });
      if (res?.authorization_url) {
        window.location.href = res.authorization_url;
      }
    } catch (err) {
      setError(err.message || "Google OAuth is unavailable.");
    }
  }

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
          <Badge tone={mfaChallengeToken ? "info" : "success"} dot>
            {mfaChallengeToken ? "MFA Step" : "Argon2id + JWT"}
          </Badge>
        </div>

        <h1 className="text-lg font-semibold text-[var(--text-primary)]">
          {mfaChallengeToken ? "Verify two-factor code" : "Sign in to your workspace"}
        </h1>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          {mfaChallengeToken
            ? "Enter a 6-digit TOTP authenticator code or single-use recovery code."
            : "Access your organization contracts, approvals, and AI repository."}
        </p>

        {error ? (
          <div
            role="alert"
            className="mt-4 rounded-md border border-[var(--status-danger)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger)]"
          >
            {error}
          </div>
        ) : null}

        {!mfaChallengeToken ? (
          <form className="mt-5 space-y-3.5" onSubmit={handlePasswordLogin}>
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
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="counsel@company.com"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor="password"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Password
                </label>
                <Link
                  href="/forgot-password"
                  className="text-[11px] text-[var(--accent-primary)] hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <Input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
              />
            </div>

            <Button type="submit" className="w-full" loading={loading}>
              <Lock className="h-3.5 w-3.5" />
              Sign In
            </Button>

            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={handleGoogleOAuth}
            >
              Continue with Google
            </Button>
          </form>
        ) : (
          <form className="mt-5 space-y-3.5" onSubmit={handleMfaVerify}>
            <div>
              <label
                htmlFor="mfa-code"
                className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
              >
                Authenticator or Recovery Code
              </label>
              <Input
                id="mfa-code"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder="123456 or ABCD-EFGH"
                required
                autoFocus
                className="font-mono-meta tracking-wider"
              />
            </div>
            <Button type="submit" className="w-full" loading={loading}>
              <ShieldCheck className="h-3.5 w-3.5" />
              Verify & Sign In
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={() => {
                setMfaChallengeToken(null);
                setMfaCode("");
                setError("");
              }}
            >
              Use another account
            </Button>
          </form>
        )}

        <div className="mt-5 space-y-2 border-t border-[var(--border-subtle)] pt-4 text-center text-xs text-[var(--text-secondary)]">
          <div>
            New to PactForge?{" "}
            <Link href="/register" className="font-medium text-[var(--accent-primary)] hover:underline">
              Create an organization
            </Link>
          </div>
          <div>
            <Link
              href="/"
              className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
            >
              <ArrowLeft className="h-3 w-3" />
              Back to marketing site
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
