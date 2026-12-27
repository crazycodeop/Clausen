"use client";

import { useState } from "react";
import Link from "next/link";
import { Alert, Button, Input } from "antd";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";
import { FormField } from "@/components/form-field";
import { apiRequest } from "@/services/apiClient";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest("/auth/forgot-password", {
        method: "POST",
        organizationId: null,
        body: JSON.stringify({ email }),
      });
      setSent(true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthSplitLayout>
      <h1 style={{ fontSize: 22, fontWeight: 600, margin: "0 0 12px" }}>
        Forgot password
      </h1>
      {sent ? (
        <Alert
          type="success"
          showIcon
          title={
            <span>
              If an account exists for <strong>{email}</strong>, a reset link has been sent.
            </span>
          }
        />
      ) : (
        <form
          onSubmit={handleSubmit}
          style={{ display: "flex", flexDirection: "column", gap: 14 }}
        >
          <FormField label="Work Email" htmlFor="fp-email" required>
            <Input
              id="fp-email"
              type="email"
              size="large"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </FormField>
          <Button type="primary" htmlType="submit" size="large" block loading={submitting}>
            Send Reset Link
          </Button>
        </form>
      )}
      <div style={{ marginTop: 14, fontSize: 13 }}>
        <Link href="/login">Back to sign in</Link>
      </div>
    </AuthSplitLayout>
  );
}
