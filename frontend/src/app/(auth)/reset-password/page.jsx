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
  const [token, setToken] = useState(sp.get("token") || "");
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    try {
      await apiRequest("/auth/reset-password", {
        method: "POST",
        organizationId: null,
        body: JSON.stringify({ token, new_password: password }),
      });
      setDone(true);
    } catch (err) {
      setError(err.message || "Reset failed.");
    }
  }

  return (
    <AuthSplitLayout>
      <h1 style={{ fontSize: 22, fontWeight: 600, margin: "0 0 12px" }}>
        Reset password
      </h1>
      {done ? (
        <Alert
          type="success"
          showIcon
          title={
            <span>
              Password updated. <Link href="/login">Sign in</Link>
            </span>
          }
        />
      ) : (
        <form
          onSubmit={handleSubmit}
          style={{ display: "flex", flexDirection: "column", gap: 14 }}
        >
          <FormField label="Reset Token" htmlFor="rp-token" required>
            <Input
              id="rp-token"
              size="large"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              required
            />
          </FormField>
          <FormField label="New Password" htmlFor="rp-pass" required>
            <Input.Password
              id="rp-pass"
              size="large"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </FormField>
          {error ? <Alert type="error" showIcon title={error} /> : null}
          <Button type="primary" htmlType="submit" size="large" block>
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
