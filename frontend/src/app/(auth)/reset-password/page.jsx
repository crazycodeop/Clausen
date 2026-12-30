"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Alert, Button, Input } from "antd";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";
import { FormField } from "@/components/form-field";
import { apiRequest } from "@/services/apiClient";

function ResetInner() {
  const sp = useSearchParams();
  const token = (sp.get("token") || "").trim();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest("/auth/reset-password", {
        method: "POST",
        organizationId: null,
        body: JSON.stringify({ token, new_password: password }),
      });
      setDone(true);
    } catch (err) {
      setError(err.message || "Reset link is invalid or has expired.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthSplitLayout>
      <h1 style={{ fontSize: 22, fontWeight: 600, margin: "0 0 12px" }}>
        Set your password
      </h1>
      {!token ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Alert
            type="error"
            showIcon
            title="This reset link is missing a valid token. Please request a new link."
          />
          <Link href="/forgot-password">
            <Button type="primary" block>
              Request New Reset Link
            </Button>
          </Link>
        </div>
      ) : done ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Alert
            type="success"
            showIcon
            title="Password updated successfully."
          />
          <Link href="/login">
            <Button type="primary" block>
              Sign In
            </Button>
          </Link>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          style={{ display: "flex", flexDirection: "column", gap: 14 }}
        >
          <FormField
            label="New Password"
            htmlFor="rp-pass"
            required
            hint="Minimum 8 characters."
          >
            <Input.Password
              id="rp-pass"
              size="large"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter new password"
              autoComplete="new-password"
              required
            />
          </FormField>
          <FormField
            label="Confirm New Password"
            htmlFor="rp-confirm"
            required
          >
            <Input.Password
              id="rp-confirm"
              size="large"
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              autoComplete="new-password"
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
            Update Password
          </Button>
        </form>
      )}
    </AuthSplitLayout>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetInner />
    </Suspense>
  );
}
