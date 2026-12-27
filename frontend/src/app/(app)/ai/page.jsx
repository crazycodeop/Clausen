"use client";

import { useQuery } from "@tanstack/react-query";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function AIPage() {
  const { isAuthenticated, activeOrganizationId } = useAuth();
  const playbooksQuery = useQuery({
    queryKey: ["ai-playbooks", activeOrganizationId],
    queryFn: () => apiRequest("/ai/playbooks"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  return (
    <div>
      <PageHeader title="AI Review" />
      <DataTable
        columns={[
          { key: "name", header: "Playbook" },
          { key: "description", header: "Description", render: (r) => r.description || "—" },
        ]}
        rows={playbooksQuery.data || []}
        loading={playbooksQuery.isLoading}
        emptyTitle="No AI playbooks configured"
      />
    </div>
  );
}
