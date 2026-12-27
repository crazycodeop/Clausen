"use client";

import { useQuery } from "@tanstack/react-query";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-badge";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function WorkflowsPage() {
  const { isAuthenticated, activeOrganizationId } = useAuth();
  const wfQuery = useQuery({
    queryKey: ["workflows-all", activeOrganizationId],
    queryFn: () => apiRequest("/workflows"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  return (
    <div>
      <PageHeader title="Workflows" />
      <DataTable
        columns={[
          { key: "name", header: "Workflow" },
          { key: "trigger_type", header: "Trigger" },
          { key: "is_active", header: "Status", render: (r) => <StatusPill status={r.is_active ? "Active" : "Inactive"} tone={r.is_active ? "success" : "neutral"} /> },
        ]}
        rows={wfQuery.data || []}
        loading={wfQuery.isLoading}
        emptyTitle="No custom workflows configured"
      />
    </div>
  );
}
