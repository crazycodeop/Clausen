"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-badge";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function RenewalsPage() {
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const renewalsQuery = useQuery({
    queryKey: ["renewals-all", activeOrganizationId],
    queryFn: () => apiRequest("/renewals"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const obligationsQuery = useQuery({
    queryKey: ["obligations-all", activeOrganizationId],
    queryFn: () => apiRequest("/obligations"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <PageHeader
        title="Renewals & Obligations"
        subtitle="Upcoming renewal notice deadlines and post-execution obligations."
      />

      <div>
        <h2 style={{ fontSize: 14, fontWeight: 600, margin: "0 0 10px" }}>
          Renewal Schedules
        </h2>
        <DataTable
          columns={[
            {
              key: "contract_title",
              header: "Contract",
              render: (r) => (
                <Link href={`/contracts/${r.contract_id}`} style={{ fontWeight: 500 }}>
                  {r.contract_number} — {r.contract_title}
                </Link>
              ),
            },
            { key: "renewal_type", header: "Type" },
            {
              key: "next_renewal_date",
              header: "Next Renewal",
              cellClassName: "font-mono-meta",
              render: (r) => r.next_renewal_date || "—",
            },
            {
              key: "notice_deadline_date",
              header: "Notice Deadline",
              cellClassName: "font-mono-meta",
              render: (r) => r.notice_deadline_date || "—",
            },
            {
              key: "status",
              header: "Status",
              render: (r) => <StatusPill status={r.status} tone="info" />,
            },
          ]}
          rows={renewalsQuery.data || []}
          emptyTitle="No renewals scheduled"
        />
      </div>

      <div>
        <h2 style={{ fontSize: 14, fontWeight: 600, margin: "0 0 10px" }}>
          Obligations
        </h2>
        <DataTable
          columns={[
            {
              key: "title",
              header: "Obligation",
              render: (o) => (
                <Link href={`/contracts/${o.contract_id}`} style={{ fontWeight: 500 }}>
                  {o.title}
                </Link>
              ),
            },
            { key: "contract_number", header: "Contract", cellClassName: "font-mono-meta" },
            {
              key: "due_date",
              header: "Due",
              cellClassName: "font-mono-meta",
              render: (o) => o.due_date || "—",
            },
            {
              key: "status",
              header: "Status",
              render: (o) => (
                <StatusPill
                  status={o.status}
                  tone={o.status === "completed" ? "success" : "warning"}
                />
              ),
            },
          ]}
          rows={obligationsQuery.data || []}
          emptyTitle="No obligations recorded"
        />
      </div>
    </div>
  );
}
