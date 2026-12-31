"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Button, Col, Input, Row, Select, Space } from "antd";
import { ArrowRight, Search } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function RedlineReviewsPage() {
  const { isAuthenticated, activeOrganizationId } = useAuth();
  const [statusFilter, setStatusFilter] = useState("");
  const [q, setQ] = useState("");

  const queueQuery = useQuery({
    queryKey: ["redline-reviews-queue", activeOrganizationId, statusFilter, q],
    queryFn: () => {
      const p = new URLSearchParams();
      if (statusFilter) p.set("status_filter", statusFilter);
      if (q.trim()) p.set("q", q.trim());
      return apiRequest(`/redline-reviews?${p.toString()}`);
    },
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const summary = queueQuery.data?.summary || { total: 0, in_review: 0, completed: 0 };
  const items = queueQuery.data?.items || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <PageHeader
        title="Redline Reviews"
        count={summary.total}
        subtitle="Organisation-wide queue of external party-proposed contract revisions."
      />

      <div className="cl-kpi-strip">
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Total reviews</span>
          <span className="cl-kpi-value">{summary.total}</span>
        </div>
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">In review</span>
          <span className="cl-kpi-value">{summary.in_review}</span>
          <span className="cl-kpi-meta">Awaiting reviewer decisions</span>
        </div>
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Completed</span>
          <span className="cl-kpi-value">{summary.completed}</span>
        </div>
      </div>

      <div className="cl-panel">
        <div className="cl-panel-body">
          <Row gutter={[12, 12]}>
            <Col xs={24} md={10}>
              <Input
                allowClear
                prefix={<Search size={14} style={{ color: "var(--cl-text-muted)" }} />}
                placeholder="Search review, filename, or contract..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </Col>
            <Col xs={24} md={6}>
              <Select
                allowClear
                style={{ width: "100%" }}
                placeholder="All statuses"
                value={statusFilter || undefined}
                onChange={(v) => setStatusFilter(v || "")}
                options={[
                  { value: "in_review", label: "In Review" },
                  { value: "completed", label: "Completed" },
                ]}
              />
            </Col>
          </Row>
        </div>
      </div>

      <DataTable
        paginated
        loading={queueQuery.isLoading}
        rows={items}
        emptyTitle="No redline reviews yet"
        emptyDescription="Upload a revised document from any contract workspace to start a review."
        columns={[
          {
            key: "title",
            header: "Review",
            render: (r) => (
              <div>
                <Link href={`/redline-reviews/${r.id}`} style={{ fontWeight: 500 }}>
                  {r.title}
                </Link>
                <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                  {r.contract_number} — {r.contract_title} · {r.revised_filename}
                </div>
              </div>
            ),
          },
          {
            key: "changes",
            header: "Changes",
            render: (r) => (
              <Space size={4} wrap>
                <StatusBadge tone="success">+{r.additions_count}</StatusBadge>
                <StatusBadge tone="danger">−{r.deletions_count}</StatusBadge>
                <StatusBadge tone="warning">~{r.modifications_count}</StatusBadge>
              </Space>
            ),
          },
          {
            key: "baseline_version_number",
            header: "Baseline",
            render: (r) => (r.baseline_version_number ? `v${r.baseline_version_number}` : "—"),
          },
          {
            key: "status",
            header: "Status",
            render: (r) => (
              <StatusPill
                status={r.status === "completed" ? "Completed" : "In Review"}
                tone={r.status === "completed" ? "success" : "info"}
              />
            ),
          },
          {
            key: "actions",
            header: "",
            align: "right",
            render: (r) => (
              <Link href={`/redline-reviews/${r.id}`}>
                <Button size="small" icon={<ArrowRight size={13} />} iconPlacement="end">
                  Open Review
                </Button>
              </Link>
            ),
          },
        ]}
      />
    </div>
  );
}
