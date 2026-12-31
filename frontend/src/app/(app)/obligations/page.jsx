"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Col, Input, Row, Select, Space } from "antd";
import { Check, ExternalLink, RotateCcw, Search } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

const STATUS_TONE = {
  pending_review: "warning",
  upcoming: "info",
  in_progress: "info",
  completed: "success",
  overdue: "danger",
  waived: "neutral",
};

export default function ObligationsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId, isOwner, hasPermission } = useAuth();
  const canWrite = isOwner || hasPermission("contracts:contract:write");

  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [partyFilter, setPartyFilter] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);

  const oblQuery = useQuery({
    queryKey: [
      "obligations-register",
      activeOrganizationId,
      statusFilter,
      partyFilter,
      overdueOnly,
      q,
    ],
    queryFn: () => {
      const p = new URLSearchParams();
      if (statusFilter) p.set("status_filter", statusFilter);
      if (partyFilter) p.set("responsible_party", partyFilter);
      if (overdueOnly) p.set("overdue_only", "true");
      if (q.trim()) p.set("q", q.trim());
      return apiRequest(`/obligations?${p.toString()}`);
    },
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const allQuery = useQuery({
    queryKey: ["obligations-all-summary", activeOrganizationId],
    queryFn: () => apiRequest("/obligations"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const summary = useMemo(() => {
    const items = allQuery.data || [];
    return {
      total: items.length,
      pending: items.filter((i) => i.status === "pending_review").length,
      overdue: items.filter((i) => i.is_overdue).length,
      completed: items.filter((i) => i.status === "completed").length,
    };
  }, [allQuery.data]);

  async function runAction(id, action) {
    try {
      await apiRequest(`/obligations/${id}/${action}`, { method: "POST" });
      queryClient.invalidateQueries({ queryKey: ["obligations-register"] });
      queryClient.invalidateQueries({ queryKey: ["obligations-all-summary"] });
      queryClient.invalidateQueries({ queryKey: ["contract-obligations"] });
      queryClient.invalidateQueries({ queryKey: ["todo-queue"] });
      notify({ title: `Obligation ${action}ed`, tone: "success" });
    } catch (err) {
      notify({ title: "Action failed", description: err.message, tone: "danger" });
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <PageHeader
        title="Obligations"
        count={summary.total}
        subtitle="Organisation-wide register of contractual deliverables, payments, and compliance commitments."
      />

      <div className="cl-kpi-strip">
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Total obligations</span>
          <span className="cl-kpi-value">{summary.total}</span>
        </div>
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Pending review</span>
          <span className="cl-kpi-value">{summary.pending}</span>
          <span className="cl-kpi-meta">AI suggestions awaiting confirmation</span>
        </div>
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Overdue</span>
          <span className="cl-kpi-value">{summary.overdue}</span>
          <span className="cl-kpi-meta">Require immediate attention</span>
        </div>
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Completed</span>
          <span className="cl-kpi-value">{summary.completed}</span>
        </div>
      </div>

      <div className="cl-panel">
        <div className="cl-panel-body">
          <Row gutter={[12, 12]} align="middle">
            <Col xs={24} md={8}>
              <Input
                allowClear
                prefix={<Search size={14} style={{ color: "var(--cl-text-muted)" }} />}
                placeholder="Search obligation or contract..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </Col>
            <Col xs={12} md={5}>
              <Select
                allowClear
                style={{ width: "100%" }}
                placeholder="All statuses"
                value={statusFilter || undefined}
                onChange={(v) => setStatusFilter(v || "")}
                options={[
                  { value: "pending_review", label: "Pending Review" },
                  { value: "upcoming", label: "Upcoming" },
                  { value: "in_progress", label: "In Progress" },
                  { value: "completed", label: "Completed" },
                  { value: "waived", label: "Waived" },
                ]}
              />
            </Col>
            <Col xs={12} md={5}>
              <Select
                allowClear
                style={{ width: "100%" }}
                placeholder="Responsible party"
                value={partyFilter || undefined}
                onChange={(v) => setPartyFilter(v || "")}
                options={[
                  { value: "our_org", label: "Internal" },
                  { value: "counterparty", label: "External Party" },
                  { value: "both", label: "Both Parties" },
                ]}
              />
            </Col>
            <Col xs={24} md={6}>
              <Space wrap>
                <Button
                  type={overdueOnly ? "primary" : "default"}
                  danger={overdueOnly}
                  onClick={() => setOverdueOnly((v) => !v)}
                >
                  Overdue only
                </Button>
                <Button
                  icon={<RotateCcw size={13} />}
                  onClick={() => {
                    setQ("");
                    setStatusFilter("");
                    setPartyFilter("");
                    setOverdueOnly(false);
                  }}
                >
                  Reset
                </Button>
              </Space>
            </Col>
          </Row>
        </div>
      </div>

      <DataTable
        paginated
        loading={oblQuery.isLoading}
        rows={oblQuery.data || []}
        emptyTitle="No obligations found"
        emptyDescription="Extract obligations using AI inside any contract workspace or add them manually."
        columns={[
          {
            key: "title",
            header: "Obligation",
            render: (o) => (
              <div>
                <div style={{ fontWeight: 500, color: "var(--cl-text)" }}>{o.title}</div>
                <Link
                  href={`/contracts/${o.contract_id}`}
                  style={{ fontSize: 12, color: "var(--cl-text-muted)" }}
                >
                  {o.contract_number} — {o.contract_title}
                </Link>
              </div>
            ),
          },
          {
            key: "obligation_type",
            header: "Type",
            render: (o) => <StatusBadge tone="neutral">{o.obligation_type}</StatusBadge>,
          },
          {
            key: "responsible_party",
            header: "Party",
            render: (o) =>
              o.responsible_party === "our_org"
                ? "Internal"
                : o.responsible_party === "counterparty"
                  ? "External Party"
                  : "Both",
          },
          {
            key: "due_date",
            header: "Due Date",
            cellClassName: "font-mono-meta",
            render: (o) => o.due_date || "Not specified",
          },
          {
            key: "status",
            header: "Status",
            render: (o) => (
              <StatusPill
                status={o.is_overdue ? "Overdue" : String(o.status).replace(/_/g, " ")}
                tone={o.is_overdue ? "danger" : STATUS_TONE[o.status] || "neutral"}
              />
            ),
          },
          {
            key: "actions",
            header: "",
            align: "right",
            render: (o) => (
              <Space size={6} wrap>
                {canWrite && o.status === "pending_review" ? (
                  <Button
                    size="small"
                    type="primary"
                    icon={<Check size={12} />}
                    onClick={() => runAction(o.id, "confirm")}
                  >
                    Confirm
                  </Button>
                ) : null}
                {canWrite && o.status !== "completed" && o.status !== "waived" ? (
                  <Button size="small" onClick={() => runAction(o.id, "complete")}>
                    Complete
                  </Button>
                ) : null}
                <Link href={`/contracts/${o.contract_id}`}>
                  <Button size="small" icon={<ExternalLink size={12} />} />
                </Link>
              </Space>
            ),
          },
        ]}
      />
    </div>
  );
}
