"use client";

import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "antd";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function SignaturesPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const requestsQuery = useQuery({
    queryKey: ["sig-requests-all", activeOrganizationId],
    queryFn: () => apiRequest("/signatures/requests"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const providersQuery = useQuery({
    queryKey: ["sig-providers", activeOrganizationId],
    queryFn: () => apiRequest("/signatures/providers"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <PageHeader
        title="Signatures"
        subtitle="Monitor signature providers, envelopes, and signer status."
      />

      <div>
        <h2 style={{ fontSize: 14, fontWeight: 600, margin: "0 0 10px" }}>
          Providers
        </h2>
        <DataTable
          columns={[
            { key: "display_name", header: "Provider" },
            { key: "provider_code", header: "Code", cellClassName: "font-mono-meta" },
            {
              key: "environment",
              header: "Environment",
              render: (p) => <StatusBadge tone="neutral">{p.environment}</StatusBadge>,
            },
            {
              key: "is_default",
              header: "Default",
              render: (p) =>
                p.is_default ? <StatusBadge tone="success">Default</StatusBadge> : "—",
            },
          ]}
          rows={providersQuery.data || []}
          emptyTitle="Built-in sandbox signer is active by default"
        />
      </div>

      <div>
        <h2 style={{ fontSize: 14, fontWeight: 600, margin: "0 0 10px" }}>
          Envelopes
        </h2>
        <DataTable
          searchable
          columns={[
            {
              key: "title",
              header: "Title",
              render: (s) => (
                <div>
                  <Link href={`/contracts/${s.contract_id}`} style={{ fontWeight: 500 }}>
                    {s.title}
                  </Link>
                  {s.is_sandbox && s.sandbox_disclaimer ? (
                    <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                      {s.sandbox_disclaimer}
                    </div>
                  ) : null}
                </div>
              ),
            },
            {
              key: "signing_placement_mode",
              header: "Placement",
              render: (s) => (
                <StatusBadge tone="neutral">{s.signing_placement_mode}</StatusBadge>
              ),
            },
            {
              key: "status",
              header: "Status",
              render: (s) => (
                <StatusPill
                  status={s.status}
                  tone={
                    s.status === "completed"
                      ? "success"
                      : s.status === "declined"
                        ? "danger"
                        : "info"
                  }
                />
              ),
            },
            {
              key: "participants",
              header: "Signers",
              render: (s) =>
                (s.participants || []).map((p) => `${p.name} (${p.status})`).join(", "),
            },
            {
              key: "actions",
              header: "",
              align: "right",
              render: (s) =>
                s.status !== "completed" && s.status !== "declined" ? (
                  <Button
                    size="small"
                    onClick={async () => {
                      await apiRequest(`/signatures/requests/${s.id}/remind`, {
                        method: "POST",
                      });
                      queryClient.invalidateQueries({ queryKey: ["sig-requests-all"] });
                      notify({ title: "Reminder sent", tone: "success" });
                    }}
                  >
                    Remind
                  </Button>
                ) : null,
            },
          ]}
          rows={requestsQuery.data || []}
          loading={requestsQuery.isLoading}
          emptyTitle="No signature requests yet"
        />
      </div>
    </div>
  );
}
