"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Col, Input, Modal, Row, Segmented, Select, Space, Spin } from "antd";
import { ChevronDown, ChevronRight, ExternalLink, RotateCcw, Search, X } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

const SEV_TONE = {
  critical: "danger",
  high: "danger",
  medium: "warning",
  low: "info",
  informational: "neutral",
};

const STATUS_TONE = {
  open: "warning",
  acknowledged: "info",
  resolved: "success",
  dismissed: "neutral",
};

export default function RiskCompliancePage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [severity, setSeverity] = useState("");
  const [category, setCategory] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [q, setQ] = useState("");
  const [expandedId, setExpandedId] = useState(null);
  const [groupMode, setGroupMode] = useState("contract"); // "contract" | "flat"
  const [collapsedContracts, setCollapsedContracts] = useState({});
  const [dismissTarget, setDismissTarget] = useState(null);
  const [dismissReason, setDismissReason] = useState("");

  const riskQuery = useQuery({
    queryKey: ["risk-compliance", activeOrganizationId, severity, category, statusFilter, q],
    queryFn: () => {
      const p = new URLSearchParams();
      if (severity) p.set("severity", severity);
      if (category) p.set("category", category);
      if (statusFilter) p.set("status_filter", statusFilter);
      if (q.trim()) p.set("q", q.trim());
      return apiRequest(`/risk-compliance?${p.toString()}`);
    },
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  async function updateFinding(f, status, reason = null) {
    try {
      await apiRequest(`/contracts/${f.contract_id}/risk-findings/${f.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status, dismiss_reason: reason }),
      });
      queryClient.invalidateQueries({ queryKey: ["risk-compliance"] });
      queryClient.invalidateQueries({ queryKey: ["contract-risks"] });
      setDismissTarget(null);
      setDismissReason("");
      notify({ title: `Finding marked ${status}`, tone: "success" });
    } catch (err) {
      notify({ title: "Update failed", description: err.message, tone: "danger" });
    }
  }

  const summary = riskQuery.data?.summary || {
    total: 0,
    critical_high: 0,
    open: 0,
    resolved: 0,
    dismissed: 0,
    contracts_affected: 0,
  };
  const items = useMemo(() => riskQuery.data?.items || [], [riskQuery.data?.items]);

  const groupedByContract = useMemo(() => {
    const map = new Map();
    items.forEach((f) => {
      if (!map.has(f.contract_id)) {
        map.set(f.contract_id, {
          contract_id: f.contract_id,
          contract_number: f.contract_number,
          contract_title: f.contract_title,
          findings: [],
          critical_high: 0,
          open: 0,
        });
      }
      const grp = map.get(f.contract_id);
      grp.findings.push(f);
      if (f.severity === "critical" || f.severity === "high") {
        if (f.status !== "resolved" && f.status !== "dismissed") {
          grp.critical_high += 1;
        }
      }
      if (f.status === "open") grp.open += 1;
    });
    return Array.from(map.values()).sort(
      (a, b) => b.critical_high - a.critical_high || b.open - a.open
    );
  }, [items]);

  function renderFindingRow(f, showContractSubtitle = false) {
    const isOpen = expandedId === f.id;
    return (
      <div
        key={f.id}
        style={{ borderBottom: "1px solid var(--cl-border-subtle)" }}
      >
        <button
          type="button"
          className="cl-list-row"
          onClick={() => setExpandedId(isOpen ? null : f.id)}
          style={{
            width: "100%",
            background: "transparent",
            border: "none",
            textAlign: "left",
            cursor: "pointer",
            color: "inherit",
            paddingLeft: showContractSubtitle ? 18 : 28,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            {isOpen ? (
              <ChevronDown size={14} style={{ color: "var(--cl-text-muted)", flexShrink: 0 }} />
            ) : (
              <ChevronRight size={14} style={{ color: "var(--cl-text-muted)", flexShrink: 0 }} />
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 500, fontSize: 13.5, color: "var(--cl-text)" }}>
                {f.title}
              </div>
              <div style={{ fontSize: 12, color: "var(--cl-text-muted)", marginTop: 2 }}>
                {showContractSubtitle
                  ? `${f.contract_number} — ${f.contract_title} · ${f.category}`
                  : f.category}
              </div>
            </div>
          </div>
          <Space size={8} style={{ flexShrink: 0 }}>
            <StatusBadge tone={SEV_TONE[f.severity] || "neutral"}>
              {f.severity}
            </StatusBadge>
            <StatusPill
              status={f.status}
              tone={STATUS_TONE[f.status] || "neutral"}
            />
          </Space>
        </button>
        {isOpen ? (
          <div
            style={{
              padding: `0 18px 14px ${showContractSubtitle ? 42 : 52}px`,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div style={{ fontSize: 13, lineHeight: 1.55 }}>{f.explanation}</div>
            {f.suggested_action ? (
              <div style={{ fontSize: 12.5, color: "var(--cl-text-muted)" }}>
                <strong>Suggested action:</strong> {f.suggested_action}
              </div>
            ) : null}
            <Space size={8} wrap>
              {showContractSubtitle ? (
                <Link href={`/contracts/${f.contract_id}`}>
                  <Button size="small">Open Contract</Button>
                </Link>
              ) : null}
              {f.status === "open" ? (
                <>
                  <Button
                    size="small"
                    onClick={() => updateFinding(f, "acknowledged")}
                  >
                    Acknowledge
                  </Button>
                  <Button size="small" onClick={() => setDismissTarget(f)}>
                    Dismiss
                  </Button>
                </>
              ) : null}
              {f.status !== "resolved" && f.status !== "dismissed" ? (
                <Button
                  size="small"
                  type="primary"
                  onClick={() => updateFinding(f, "resolved")}
                >
                  Mark Resolved
                </Button>
              ) : null}
            </Space>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <PageHeader
        title="Risk & Compliance"
        count={summary.total}
        subtitle="Portfolio-wide view of identified contractual risks across all accessible agreements."
      />

      <div className="cl-kpi-strip">
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Total risks</span>
          <span className="cl-kpi-value">{summary.total}</span>
          <span className="cl-kpi-meta">
            {summary.contracts_affected} contract(s) affected
          </span>
        </div>
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Critical / High</span>
          <span className="cl-kpi-value">{summary.critical_high}</span>
          <span className="cl-kpi-meta">Unresolved high-severity items</span>
        </div>
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Awaiting review</span>
          <span className="cl-kpi-value">{summary.open}</span>
        </div>
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Resolved / Dismissed</span>
          <span className="cl-kpi-value">{summary.resolved + summary.dismissed}</span>
        </div>
      </div>

      <div className="cl-panel">
        <div className="cl-panel-body">
          <Row gutter={[12, 12]}>
            <Col xs={24} md={8}>
              <Input
                allowClear
                prefix={<Search size={14} style={{ color: "var(--cl-text-muted)" }} />}
                placeholder="Search finding or contract..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </Col>
            <Col xs={12} md={4}>
              <Select
                allowClear
                style={{ width: "100%" }}
                placeholder="Severity"
                value={severity || undefined}
                onChange={(v) => setSeverity(v || "")}
                options={[
                  { value: "critical", label: "Critical" },
                  { value: "high", label: "High" },
                  { value: "medium", label: "Medium" },
                  { value: "low", label: "Low" },
                ]}
              />
            </Col>
            <Col xs={12} md={4}>
              <Select
                allowClear
                style={{ width: "100%" }}
                placeholder="Category"
                value={category || undefined}
                onChange={(v) => setCategory(v || "")}
                options={[
                  { value: "financial", label: "Financial" },
                  { value: "legal", label: "Legal" },
                  { value: "operational", label: "Operational" },
                  { value: "confidentiality", label: "Confidentiality" },
                  { value: "termination", label: "Termination" },
                  { value: "compliance", label: "Compliance" },
                ]}
              />
            </Col>
            <Col xs={12} md={4}>
              <Select
                allowClear
                style={{ width: "100%" }}
                placeholder="Status"
                value={statusFilter || undefined}
                onChange={(v) => setStatusFilter(v || "")}
                options={[
                  { value: "open", label: "Open" },
                  { value: "acknowledged", label: "Acknowledged" },
                  { value: "resolved", label: "Resolved" },
                  { value: "dismissed", label: "Dismissed" },
                ]}
              />
            </Col>
            <Col xs={12} md={4}>
              <Button
                block
                icon={<RotateCcw size={13} />}
                onClick={() => {
                  setQ("");
                  setSeverity("");
                  setCategory("");
                  setStatusFilter("");
                }}
              >
                Reset
              </Button>
            </Col>
          </Row>
        </div>
      </div>

      <div className="cl-panel">
        <div className="cl-panel-header" style={{ flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <h2 className="cl-panel-title">Risk Findings</h2>
            <span className="cl-count-pill">{items.length}</span>
          </div>
          <Segmented
            size="small"
            value={groupMode}
            onChange={setGroupMode}
            options={[
              { label: "By Contract", value: "contract" },
              { label: "All Findings", value: "flat" },
            ]}
          />
        </div>

        {riskQuery.isLoading ? (
          <div style={{ padding: 48, textAlign: "center" }}>
            <Spin />
          </div>
        ) : items.length === 0 ? (
          <div style={{ padding: "36px 20px" }}>
            <EmptyState
              title="No risk findings match"
              description="Run a risk assessment inside any contract to populate portfolio findings."
            />
          </div>
        ) : groupMode === "contract" ? (
          groupedByContract.map((grp) => {
            const isCollapsed = Boolean(collapsedContracts[grp.contract_id]);
            return (
              <div
                key={grp.contract_id}
                style={{ borderBottom: "1px solid var(--cl-border)" }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 10,
                    padding: "11px 18px",
                    background: "var(--cl-surface-subtle)",
                    borderBottom: isCollapsed
                      ? "none"
                      : "1px solid var(--cl-border-subtle)",
                  }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedContracts((prev) => ({
                        ...prev,
                        [grp.contract_id]: !prev[grp.contract_id],
                      }))
                    }
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      minWidth: 0,
                      flex: "1 1 220px",
                      background: "transparent",
                      border: "none",
                      padding: 0,
                      textAlign: "left",
                      cursor: "pointer",
                      color: "inherit",
                    }}
                  >
                    {isCollapsed ? (
                      <ChevronRight
                        size={15}
                        style={{ color: "var(--cl-text-muted)", flexShrink: 0 }}
                      />
                    ) : (
                      <ChevronDown
                        size={15}
                        style={{ color: "var(--cl-text-muted)", flexShrink: 0 }}
                      />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 600,
                          fontSize: 13.5,
                          color: "var(--cl-text)",
                          overflowWrap: "anywhere",
                        }}
                      >
                        <span className="font-mono-meta" style={{ marginRight: 6 }}>
                          {grp.contract_number}
                        </span>
                        {grp.contract_title}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                        {grp.findings.length} finding(s) · {grp.open} open
                      </div>
                    </div>
                  </button>
                  <Space size={8} wrap>
                    {grp.critical_high > 0 ? (
                      <StatusBadge tone="danger">
                        {grp.critical_high} critical/high
                      </StatusBadge>
                    ) : null}
                    <Link href={`/contracts/${grp.contract_id}`}>
                      <Button
                        size="small"
                        icon={<ExternalLink size={12} />}
                        iconPlacement="end"
                      >
                        Open Contract
                      </Button>
                    </Link>
                  </Space>
                </div>
                {!isCollapsed
                  ? grp.findings.map((f) => renderFindingRow(f, false))
                  : null}
              </div>
            );
          })
        ) : (
          items.map((f) => renderFindingRow(f, true))
        )}
      </div>

      <Modal
        open={Boolean(dismissTarget)}
        onCancel={() => {
          setDismissTarget(null);
          setDismissReason("");
        }}
        title="Dismiss Risk Finding"
        closeIcon={<X size={16} />}
        onOk={() => updateFinding(dismissTarget, "dismissed", dismissReason)}
        okText="Dismiss Finding"
        okButtonProps={{ disabled: !dismissReason.trim() }}
      >
        <Input.TextArea
          rows={3}
          placeholder="Explain why this finding is dismissed..."
          value={dismissReason}
          onChange={(e) => setDismissReason(e.target.value)}
        />
      </Modal>
    </div>
  );
}
