"use client";

import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, RotateCcw, X } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function ApprovalsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const inboxQuery = useQuery({
    queryKey: ["approvals-inbox", activeOrganizationId],
    queryFn: () => apiRequest("/approvals/inbox"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  async function handleDecide(requestId, decision) {
    try {
      await apiRequest(`/approvals/${requestId}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision, comments: `Decided via Inbox: ${decision}` }),
      });
      queryClient.invalidateQueries({ queryKey: ["approvals-inbox"] });
      notify({ title: `Decision recorded: ${decision}`, tone: "success" });
    } catch (err) {
      notify({ title: "Decision failed", description: err.message, tone: "danger" });
    }
  }

  return (
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="Governance Queue"
        title="Approvals Inbox"
        description="Review sequential and parallel contract approval requests assigned to you."
      />

      <DataTable
        searchable
        searchPlaceholder="Filter approvals by contract or gate..."
        paginated
        pageSize={15}
        columns={[
          {
            key: "contract_number",
            header: "Contract",
            sortable: true,
            render: (row) => (
              <Link
                href={`/contracts/${row.contract_id}`}
                className="font-mono-meta text-xs font-medium text-primary hover:underline"
              >
                {row.contract_number} — {row.contract_title}
              </Link>
            ),
          },
          { key: "title", header: "Approval Gate", sortable: true },
          { key: "approval_mode", header: "Mode", sortable: true },
          {
            key: "my_decision",
            header: "Status",
            sortable: true,
            render: (row) => (
              <StatusPill
                status={row.my_decision}
                tone={
                  row.my_decision === "approved"
                    ? "success"
                    : row.my_decision === "rejected"
                      ? "danger"
                      : "warning"
                }
              />
            ),
          },
          {
            key: "actions",
            header: "Decision",
            align: "right",
            render: (row) =>
              row.my_decision === "pending" && row.request_status === "pending" ? (
                <div className="inline-flex items-center justify-end gap-1.5">
                  <Button
                    size="xs"
                    onClick={() => handleDecide(row.approval_request_id, "approved")}
                  >
                    <Check className="size-3" />
                    Approve
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => handleDecide(row.approval_request_id, "revision_requested")}
                  >
                    <RotateCcw className="size-3" />
                    Revise
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="destructive"
                    aria-label="Reject approval"
                    onClick={() => handleDecide(row.approval_request_id, "rejected")}
                  >
                    <X className="size-3" />
                  </Button>
                </div>
              ) : null,
          },
        ]}
        rows={inboxQuery.data || []}
        loading={inboxQuery.isLoading}
        emptyTitle="No approval requests in your inbox"
        emptyDescription="Pending contract approvals routed to you will appear here."
      />
    </div>
  );
}
