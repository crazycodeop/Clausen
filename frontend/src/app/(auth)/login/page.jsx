"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Button, Input } from "antd";
import { ShieldCheck } from "lucide-react";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";
import { FormField } from "@/components/form-field";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function LoginPage() {
  const router = useRouter();
  const { notify } = useToast();
  const { completeAuthSession } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaChallengeToken, setMfaChallengeToken] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleLogin(e) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await apiRequest("/auth/login", {
        method: "POST",
        organizationId: null,
        body: JSON.stringify({ email, password }),
      });
      if (res.status === "mfa_required") {
        setMfaChallengeToken(res.mfa_challenge_token);
        return;
      }
      await completeAuthSession(res);
      notify({ title: "Signed in", tone: "success" });
      router.push("/dashboard");
    } catch (err) {
      setError(err.message || "Invalid email or password.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyMfa(e) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await apiRequest("/auth/mfa/verify", {
        method: "POST",
        organizationId: null,
        body: JSON.stringify({
          mfa_challenge_token: mfaChallengeToken,
          code: mfaCode.trim(),
        }),
      });
      await completeAuthSession(res);
      notify({ title: "Signed in", tone: "success" });
      router.push("/dashboard");
    } catch (err) {
      setError(err.message || "Invalid verification code.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthSplitLayout>
      {mfaChallengeToken ? (
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 600, margin: "0 0 4px" }}>
            Two factor verification
          </h1>
          <p style={{ fontSize: 13, color: "var(--cl-text-muted)", margin: "0 0 20px" }}>
            Enter your authenticator or recovery code.
          </p>
          <form
            onSubmit={handleVerifyMfa}
            noValidate
            style={{ display: "flex", flexDirection: "column", gap: 14 }}
          >
            <FormField label="Authenticator or Recovery Code" htmlFor="mfa-code">
              <Input
                id="mfa-code"
                name="code"
                size="large"
                className="font-mono-meta"
                placeholder="123456 or ABCD-EFGH"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                required
              />
            </FormField>
            {error ? <Alert type="error" showIcon title={error} /> : null}
            <Button
              type="primary"
              htmlType="submit"
              size="large"
              block
              loading={submitting}
              icon={<ShieldCheck size={16} />}
            >
              Verify &amp; Sign In
            </Button>
            <Button
              type="link"
              size="small"
              onClick={() => {
                setMfaChallengeToken("");
                setMfaCode("");
                setError("");
              }}
            >
              Back to sign in
            </Button>
          </form>
        </div>
      ) : (
        <div>
          <h1
            style={{
              fontSize: 22,
              fontWeight: 600,
              letterSpacing: "-0.025em",
              margin: "0 0 6px",
              color: "var(--cl-text)",
            }}
          >
            Sign in
          </h1>
          <p style={{ fontSize: 13, color: "var(--cl-text-muted)", margin: "0 0 24px" }}>
            Access your Clausen contract workspace.
          </p>
          <form
            onSubmit={handleLogin}
            noValidate
            style={{ display: "flex", flexDirection: "column", gap: 14 }}
          >
            <FormField label="Work Email" htmlFor="login-email">
              <Input
                id="login-email"
                type="email"
                size="large"
                autoComplete="email"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Password" htmlFor="login-password">
              <Input.Password
                id="login-password"
                size="large"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </FormField>
            {error ? <Alert type="error" showIcon title={error} /> : null}
            <Button
              type="primary"
              htmlType="submit"
              size="large"
              block
              loading={submitting}
            >
              Sign In
            </Button>
          </form>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "6px 16px",
              marginTop: 14,
              fontSize: 12.5,
            }}
          >
            <Link
              href="/forgot-password"
              style={{ color: "var(--cl-text-muted)", whiteSpace: "nowrap" }}
            >
              Forgot password?
            </Link>
            <span
              style={{
                color: "var(--cl-text-muted)",
                textAlign: "right",
                whiteSpace: "nowrap",
              }}
            >
              Managed by your admin
            </span>
          </div>
        </div>
      )}
    </AuthSplitLayout>
  );
}
