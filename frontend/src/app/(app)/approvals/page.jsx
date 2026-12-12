"use client";

import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, RotateCcw, X } from "lucide-react";
import { StatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { useToast } from "@/components/ui/Toast";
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
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Approvals Inbox
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Review sequential and parallel contract approval requests assigned to you.
        </p>
      </div>

      <DataTable
        columns={[
          {
            key: "contract_number",
            header: "Contract",
            render: (row) => (
              <Link
                href={`/contracts/${row.contract_id}`}
                className="font-mono-meta text-xs text-[var(--accent-primary)] hover:underline"
              >
                {row.contract_number} — {row.contract_title}
              </Link>
            ),
          },
          { key: "title", header: "Approval Gate" },
          { key: "approval_mode", header: "Mode" },
          {
            key: "my_decision",
            header: "Status",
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
            render: (row) =>
              row.my_decision === "pending" && row.request_status === "pending" ? (
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    onClick={() => handleDecide(row.approval_request_id, "approved")}
                  >
                    <Check className="h-3.5 w-3.5" />
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleDecide(row.approval_request_id, "revision_requested")}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Revise
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => handleDecide(row.approval_request_id, "rejected")}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : null,
          },
        ]}
        rows={inboxQuery.data || []}
        loading={inboxQuery.isLoading}
        emptyTitle="No approval requests in your inbox"
      />
    </div>
  );
}
