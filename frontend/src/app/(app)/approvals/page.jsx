"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Input, Modal, Space, Tooltip } from "antd";
import { Check, RotateCcw, X } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function ApprovalsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [target, setTarget] = useState(null);
  const [remarks, setRemarks] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const inboxQuery = useQuery({
    queryKey: ["approvals-inbox", activeOrganizationId],
    queryFn: () => apiRequest("/approvals/inbox"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  async function handleDecide() {
    if (!target) return;
    if (target.decision !== "approved" && !remarks.trim()) {
      notify({ title: "Remarks are required", tone: "danger" });
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(`/approvals/${target.row.approval_request_id}/decide`, {
        method: "POST",
        body: JSON.stringify({
          decision: target.decision,
          comments: remarks.trim() || null,
        }),
      });
      setTarget(null);
      setRemarks("");
      queryClient.invalidateQueries({ queryKey: ["approvals-inbox"] });
      notify({ title: "Decision recorded", tone: "success" });
    } catch (err) {
      notify({ title: "Decision failed", description: err.message, tone: "danger" });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Assigned Reviews & Approvals"
        count={(inboxQuery.data || []).length}
        subtitle="Contracts waiting for your review, approval, or revision remarks."
      />

      <DataTable
        searchable
        columns={[
          {
            key: "contract_title",
            header: "Contract",
            render: (r) => (
              <div>
                <Link
                  href={`/contracts/${r.contract_id}`}
                  style={{ fontWeight: 500 }}
                >
                  {r.contract_title}
                </Link>
                <div className="font-mono-meta" style={{ color: "var(--cl-text-muted)" }}>
                  {r.contract_number}
                </div>
              </div>
            ),
          },
          {
            key: "review_type",
            header: "Required Action",
            render: (r) => (r.review_type === "review" ? "Review" : "Approval"),
          },
          {
            key: "created_at",
            header: "Assigned",
            cellClassName: "font-mono-meta",
            render: (r) => (
              <span style={{ color: "var(--cl-text-muted)" }}>
                {new Date(r.created_at).toLocaleDateString()}
              </span>
            ),
          },
          {
            key: "my_decision",
            header: "Status",
            render: (r) => (
              <StatusPill
                status={r.my_decision}
                tone={
                  r.my_decision === "approved"
                    ? "success"
                    : r.my_decision === "rejected"
                      ? "danger"
                      : "warning"
                }
              />
            ),
          },
          {
            key: "actions",
            header: "Actions",
            align: "right",
            render: (r) =>
              r.is_my_turn ? (
                <Space size={6}>
                  <Tooltip title="Approve">
                    <Button
                      type="primary"
                      size="small"
                      icon={<Check size={13} />}
                      onClick={() => {
                        setRemarks("");
                        setTarget({ row: r, decision: "approved" });
                      }}
                    />
                  </Tooltip>
                  <Tooltip title="Request revision">
                    <Button
                      size="small"
                      icon={<RotateCcw size={13} />}
                      onClick={() => {
                        setRemarks("");
                        setTarget({ row: r, decision: "revision_requested" });
                      }}
                    />
                  </Tooltip>
                  <Tooltip title="Reject">
                    <Button
                      danger
                      size="small"
                      icon={<X size={13} />}
                      onClick={() => {
                        setRemarks("");
                        setTarget({ row: r, decision: "rejected" });
                      }}
                    />
                  </Tooltip>
                </Space>
              ) : null,
          },
        ]}
        rows={inboxQuery.data || []}
        loading={inboxQuery.isLoading}
        emptyTitle="No pending assignments"
      />

      <Modal
        open={Boolean(target)}
        onCancel={() => setTarget(null)}
        title={
          target?.decision === "approved"
            ? "Approve"
            : target?.decision === "revision_requested"
              ? "Request revision"
              : "Reject"
        }
        closeIcon={<X size={16} />}
        onOk={handleDecide}
        okText="Confirm"
        confirmLoading={submitting}
      >
        <FormField
          label={target?.decision === "approved" ? "Remarks (optional)" : "Remarks"}
          htmlFor="ap-remarks"
          required={target?.decision !== "approved"}
        >
          <Input.TextArea
            id="ap-remarks"
            rows={3}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
          />
        </FormField>
      </Modal>
    </div>
  );
}
