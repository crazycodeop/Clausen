"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Alert, Button } from "antd";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";
import { apiRequest } from "@/services/apiClient";

function AcceptInner() {
  const sp = useSearchParams();
  const token = sp.get("token") || "";
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");

  async function accept() {
    setStatus("loading");
    try {
      await apiRequest("/organizations/invitations/accept", {
        method: "POST",
        organizationId: null,
        body: JSON.stringify({ token }),
      });
      setStatus("done");
    } catch (err) {
      setError(err.message || "Could not accept invitation.");
      setStatus("error");
    }
  }

  return (
    <AuthSplitLayout>
      <h1 style={{ fontSize: 22, fontWeight: 600, margin: "0 0 12px" }}>
        Accept Invitation
      </h1>
      {status === "done" ? (
        <Alert
          type="success"
          showIcon
          title={
            <span>
              Invitation accepted. <Link href="/dashboard">Open Dashboard</Link>
            </span>
          }
        />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <p style={{ fontSize: 13, color: "var(--cl-text-muted)", margin: 0 }}>
            Accept your invitation to join this organization workspace.
          </p>
          {error ? <Alert type="error" showIcon title={error} /> : null}
          <Button
            type="primary"
            size="large"
            block
            onClick={accept}
            disabled={!token}
            loading={status === "loading"}
          >
            Accept Invitation
          </Button>
        </div>
      )}
    </AuthSplitLayout>
  );
}

export default function AcceptInvitationPage() {
  return (
    <Suspense fallback={null}>
      <AcceptInner />
    </Suspense>
  );
}
