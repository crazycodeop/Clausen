"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Button } from "antd";
import { ArrowRight } from "lucide-react";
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

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <PageHeader
        title="Renewals"
        subtitle="Renewal schedules and notice deadlines across all contracts."
        actions={
          <Link href="/obligations">
            <Button icon={<ArrowRight size={13} />} iconPlacement="end">
              Obligations Register
            </Button>
          </Link>
        }
      />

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
  );
}
