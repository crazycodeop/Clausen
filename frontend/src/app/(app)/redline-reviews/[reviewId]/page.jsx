"use client";

import { use } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Space, Spin } from "antd";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function RedlineReviewWorkspacePage({ params }) {
  const { reviewId } = use(params);
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const detailQuery = useQuery({
    queryKey: ["redline-review-detail", activeOrganizationId, reviewId],
    queryFn: () => apiRequest(`/redline-reviews/${reviewId}`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(reviewId),
  });

  const review = detailQuery.data;

  async function decide(changeId, decision) {
    try {
      await apiRequest(
        `/contracts/${review.contract_id}/redline-reviews/${review.id}/changes/${changeId}`,
        {
          method: "PATCH",
          body: JSON.stringify({ decision }),
        }
      );
      queryClient.invalidateQueries({
        queryKey: ["redline-review-detail", activeOrganizationId, reviewId],
      });
      queryClient.invalidateQueries({ queryKey: ["redline-reviews-queue"] });
      notify({ title: `Change marked ${decision}`, tone: "success" });
    } catch (err) {
      notify({ title: "Could not save decision", description: err.message, tone: "danger" });
    }
  }

  if (detailQuery.isLoading) {
    return (
      <div style={{ padding: 64, textAlign: "center" }}>
        <Spin size="large" />
      </div>
    );
  }

  if (!review) {
    return (
      <EmptyState
        title="Redline review not found"
        action={
          <Link href="/redline-reviews">
            <Button type="primary">Back to Queue</Button>
          </Link>
        }
      />
    );
  }

  const changes = review.changes || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div>
        <Link
          href="/redline-reviews"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            fontSize: 12.5,
            color: "var(--cl-text-muted)",
            marginBottom: 8,
          }}
        >
          <ArrowLeft size={13} /> Back to Redline Reviews
        </Link>
        <PageHeader
          title={review.title}
          subtitle={`${review.contract_number} — ${review.contract_title} · Baseline v${review.baseline_version_number || "?"} vs ${review.revised_filename}`}
          actions={
            <Link href={`/contracts/${review.contract_id}`}>
              <Button icon={<ExternalLink size={13} />} iconPlacement="end">
                Open Contract
              </Button>
            </Link>
          }
        />
      </div>

      <div className="cl-panel">
        <div className="cl-panel-header">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <h2 className="cl-panel-title">Proposed Changes</h2>
            <span className="cl-count-pill">{changes.length}</span>
            <StatusBadge tone="success">+{review.additions_count}</StatusBadge>
            <StatusBadge tone="danger">−{review.deletions_count}</StatusBadge>
            <StatusBadge tone="warning">~{review.modifications_count}</StatusBadge>
          </div>
          <StatusPill
            status={review.status === "completed" ? "Completed" : "In Review"}
            tone={review.status === "completed" ? "success" : "info"}
          />
        </div>

        {changes.length === 0 ? (
          <div style={{ padding: "36px 20px" }}>
            <EmptyState title="No text differences detected" />
          </div>
        ) : (
          changes.map((ch) => (
            <div
              key={ch.id}
              style={{
                padding: "14px 18px",
                borderBottom: "1px solid var(--cl-border-subtle)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <Space size={6} wrap>
                  <StatusBadge
                    tone={
                      ch.change_type === "inserted"
                        ? "success"
                        : ch.change_type === "deleted"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {ch.change_type}
                  </StatusBadge>
                  <StatusBadge tone="neutral">{ch.category}</StatusBadge>
                  <span style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                    {ch.location_label}
                  </span>
                </Space>
                <Space size={6} wrap>
                  <StatusPill
                    status={ch.decision}
                    tone={
                      ch.decision === "accepted"
                        ? "success"
                        : ch.decision === "rejected"
                          ? "danger"
                          : ch.decision === "flagged"
                            ? "warning"
                            : "neutral"
                    }
                  />
                  <Button
                    size="small"
                    type={ch.decision === "accepted" ? "primary" : "default"}
                    onClick={() => decide(ch.id, "accepted")}
                  >
                    Accept
                  </Button>
                  <Button
                    size="small"
                    danger={ch.decision === "rejected"}
                    onClick={() => decide(ch.id, "rejected")}
                  >
                    Reject
                  </Button>
                  <Button size="small" onClick={() => decide(ch.id, "flagged")}>
                    Flag
                  </Button>
                </Space>
              </div>

              <div className="cl-two-col">
                <div
                  style={{
                    padding: "8px 12px",
                    borderRadius: 6,
                    background: "var(--cl-surface-subtle)",
                    fontSize: 12.5,
                    lineHeight: 1.5,
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      color: "var(--cl-text-muted)",
                      marginBottom: 4,
                    }}
                  >
                    Baseline
                  </div>
                  {ch.original_text || <span style={{ opacity: 0.5 }}>(none)</span>}
                </div>
                <div
                  style={{
                    padding: "8px 12px",
                    borderRadius: 6,
                    background: "var(--cl-surface-subtle)",
                    fontSize: 12.5,
                    lineHeight: 1.5,
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      color: "var(--cl-text-muted)",
                      marginBottom: 4,
                    }}
                  >
                    Proposed Revision
                  </div>
                  {ch.proposed_text || <span style={{ opacity: 0.5 }}>(removed)</span>}
                </div>
              </div>

              {ch.ai_explanation ? (
                <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                  {ch.ai_explanation}
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
