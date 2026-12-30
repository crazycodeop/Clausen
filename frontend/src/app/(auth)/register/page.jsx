"use client";

import Link from "next/link";
import { Button } from "antd";
import { ShieldAlert } from "lucide-react";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";

export default function RegisterDisabledPage() {
  return (
    <AuthSplitLayout>
      <div style={{ textAlign: "center", padding: "12px 0" }}>
        <ShieldAlert
          size={36}
          style={{ color: "var(--cl-text-muted)", marginBottom: 12 }}
        />
        <h1 style={{ fontSize: 22, fontWeight: 600, margin: "0 0 8px" }}>
          Registration Disabled
        </h1>
        <p
          style={{
            fontSize: 13.5,
            color: "var(--cl-text-muted)",
            margin: "0 0 20px",
          }}
        >
          Public self-signup is not enabled for this workspace. Contact your
          organization administrator to request access.
        </p>
        <Link href="/login">
          <Button type="primary" block>
            Back to Sign In
          </Button>
        </Link>
      </div>
    </AuthSplitLayout>
  );
}
