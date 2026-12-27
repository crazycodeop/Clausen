"use client";

import { useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, Input } from "antd";
import { CheckCircle2 } from "lucide-react";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";
import { FormField } from "@/components/form-field";
import { apiRequest } from "@/services/apiClient";

export default function RegisterPage() {
  const [form, setForm] = useState({
    full_name: "",
    email: "",
    organization_name: "",
    password: "",
  });
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await apiRequest("/auth/register", {
        method: "POST",
        organizationId: null,
        body: JSON.stringify(form),
      });
      setDone(true);
    } catch (err) {
      setError(err.message || "Could not create account.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthSplitLayout heading="Create your organization workspace.">
      {done ? (
        <Card style={{ textAlign: "center" }}>
          <CheckCircle2 size={32} style={{ color: "#047857", marginBottom: 8 }} />
          <h1 style={{ fontSize: 18, fontWeight: 600, margin: "0 0 6px" }}>
            Check your email
          </h1>
          <p style={{ fontSize: 13, color: "var(--cl-text-muted)", margin: "0 0 16px" }}>
            We sent a verification link to <strong>{form.email}</strong>. Verify your
            address to sign in.
          </p>
          <Link href="/login">
            <Button type="primary">Go to Sign In</Button>
          </Link>
        </Card>
      ) : (
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 600, margin: "0 0 4px" }}>
            Create account
          </h1>
          <p style={{ fontSize: 13, color: "var(--cl-text-muted)", margin: "0 0 22px" }}>
            Start managing contracts for your organization.
          </p>
          <form
            onSubmit={handleSubmit}
            style={{ display: "flex", flexDirection: "column", gap: 14 }}
          >
            <FormField label="Full Name" htmlFor="reg-name" required>
              <Input
                id="reg-name"
                size="large"
                value={form.full_name}
                onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
                required
              />
            </FormField>
            <FormField label="Work Email" htmlFor="reg-email" required>
              <Input
                id="reg-email"
                type="email"
                size="large"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                required
              />
            </FormField>
            <FormField label="Organization Name" htmlFor="reg-org" required>
              <Input
                id="reg-org"
                size="large"
                value={form.organization_name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, organization_name: e.target.value }))
                }
                required
              />
            </FormField>
            <FormField label="Password" htmlFor="reg-pass" required>
              <Input.Password
                id="reg-pass"
                size="large"
                minLength={8}
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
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
              Create Account
            </Button>
          </form>
          <div style={{ textAlign: "center", marginTop: 14, fontSize: 13 }}>
            Already have an account?{" "}
            <Link href="/login" style={{ fontWeight: 500 }}>
              Sign in
            </Link>
          </div>
        </div>
      )}
    </AuthSplitLayout>
  );
}
