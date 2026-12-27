"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Alert, Spin } from "antd";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";
import { apiRequest } from "@/services/apiClient";

function VerifyInner() {
  const sp = useSearchParams();
  const token = sp.get("token") || "";
  const [status, setStatus] = useState(token ? "verifying" : "missing");

  useEffect(() => {
    if (!token) return;
    apiRequest("/auth/verify-email", {
      method: "POST",
      organizationId: null,
      body: JSON.stringify({ token }),
    })
      .then(() => setStatus("done"))
      .catch(() => setStatus("error"));
  }, [token]);

  return (
    <AuthSplitLayout>
      <h1 style={{ fontSize: 22, fontWeight: 600, margin: "0 0 12px" }}>
        Email verification
      </h1>
      {status === "verifying" ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
          <Spin size="small" /> Verifying your email...
        </div>
      ) : null}
      {status === "done" ? (
        <Alert
          type="success"
          showIcon
          title={
            <span>
              Email verified. <Link href="/login">Sign in</Link>
            </span>
          }
        />
      ) : null}
      {status === "error" || status === "missing" ? (
        <Alert type="error" showIcon title="Invalid or expired verification link." />
      ) : null}
    </AuthSplitLayout>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyInner />
    </Suspense>
  );
}
