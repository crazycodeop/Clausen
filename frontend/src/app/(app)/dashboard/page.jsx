"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Button, Segmented, Space, Spin } from "antd";
import { ArrowRight, Plus } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-badge";
import { useAuth } from "@/context/AuthContext";
import { formatCurrency } from "@/lib/currency";
import { apiRequest } from "@/services/apiClient";

export default function DashboardPage() {
  const { user, isAuthenticated, isOwner, activeOrganizationId, hasPermission } = useAuth();
  const isDrafter = isOwner || hasPermission("contracts:contract:write");
  const canDecideApprovals = hasPermission("workflows:approval:decide");
  const [assignmentTab, setAssignmentTab] = useState("pending"); // "pending" | "history"

  const analyticsQuery = useQuery({
    queryKey: ["analytics-dashboard", activeOrganizationId],
    queryFn: () => apiRequest("/analytics/dashboard"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const recentContractsQuery = useQuery({
    queryKey: ["dashboard-recent-contracts", activeOrganizationId],
    queryFn: () => apiRequest("/contracts?page_size=8"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const inboxQuery = useQuery({
    queryKey: ["approvals-inbox", activeOrganizationId, user?.id],
    queryFn: () => apiRequest("/approvals/inbox"),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && canDecideApprovals,
  });

  const sigInboxQuery = useQuery({
    queryKey: ["signatures-my-assignments", activeOrganizationId, user?.id],
    queryFn: () => apiRequest("/signatures/my-assignments"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
    refetchOnWindowFocus: true,
  });

  const summary = analyticsQuery.data?.summary || {
    total_contracts: 0,
    total_portfolio_value: 0,
    active_contracts: 0,
    expiring_30d: 0,
    pending_approvals: 0,
    open_obligations: 0,
  };

  const byStatus = (analyticsQuery.data?.by_status || []).slice(0, 5);
  const maxStageCount = Math.max(1, ...byStatus.map((s) => s.count || 0));
  const topCounterparties = (analyticsQuery.data?.top_counterparties || []).slice(0, 5);

  const approvalAssignments = (inboxQuery.data || []).map((a) => ({
    ...a,
    _kind: "approval",
    _rowKey: `appr-${a.decision_id}`,
  }));
  const signatureAssignments = (sigInboxQuery.data || []).map((s) => ({
    ...s,
    _kind: "signature",
    _rowKey: `sig-${s.participant_id}`,
  }));

  const allAssignedItems = [...approvalAssignments, ...signatureAssignments].sort(
    (a, b) => new Date(b.created_at) - new Date(a.created_at)
  );
  const pendingItems = allAssignedItems.filter((i) => i.is_my_turn);

  const recentContracts = recentContractsQuery.data?.items || [];

  // Restricted focused dashboard for Reviewers, Approvers & Internal Signatories
  if (isAuthenticated && !isDrafter) {
    const historyItems = allAssignedItems.filter((i) => !i.is_my_turn);
    const visibleItems = assignmentTab === "pending" ? pendingItems : historyItems;

    const statusLabel = (item) => {
      if (item._kind === "signature") {
        if (item.is_my_turn) return "Signature required";
        if (item.status === "signed") return "Signed";
        if (item.status === "declined") return "Declined";
        if (item.status === "waiting") return "Waiting";
        return item.status || "Pending";
      }
      if (item.is_my_turn) return "Action required";
      const s = item.my_decision || item.request_status || "pending";
      if (s === "revision_requested") return "Returned";
      if (s === "approved") return "Approved";
      if (s === "rejected") return "Rejected";
      return "Pending";
    };
    const statusTone = (item) => {
      if (item._kind === "signature") {
        if (item.is_my_turn) return "info";
        if (item.status === "signed") return "success";
        if (item.status === "declined") return "danger";
        return "neutral";
      }
      if (item.is_my_turn) return "info";
      const s = item.my_decision || item.request_status || "pending";
      if (s === "approved") return "success";
      if (s === "rejected") return "danger";
      if (s === "revision_requested") return "warning";
      return "neutral";
    };

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
        <PageHeader
          title="My Assignments"
          count={pendingItems.length}
          subtitle="Pending contracts awaiting your review, approval, or signature. Past items are kept read-only in History."
          actions={
            <Segmented
              value={assignmentTab}
              onChange={setAssignmentTab}
              options={[
                { label: `Pending (${pendingItems.length})`, value: "pending" },
                { label: `History (${historyItems.length})`, value: "history" },
              ]}
            />
          }
        />

        <div className="cl-panel">
          <div className="cl-panel-header">
            <h2 className="cl-panel-title">
              {assignmentTab === "pending" ? "Pending your action" : "Past items (view-only)"}
            </h2>
          </div>

          {inboxQuery.isLoading || sigInboxQuery.isLoading ? (
            <div style={{ padding: 48, textAlign: "center" }}>
              <Spin />
            </div>
          ) : visibleItems.length === 0 ? (
            <div style={{ padding: "36px 20px" }}>
              <EmptyState
                title={
                  assignmentTab === "pending"
                    ? "You are all caught up"
                    : "No past items yet"
                }
                description={
                  assignmentTab === "pending"
                    ? "No contracts are currently waiting for your review, approval, or signature."
                    : "Completed reviews, approvals, and signatures will appear here for read-only reference."
                }
              />
            </div>
          ) : (
            visibleItems.map((item) => (
              <div key={item._rowKey} className="cl-list-row">
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <Link
                      href={`/contracts/${item.contract_id}`}
                      style={{ fontWeight: 500, fontSize: 13.5, color: "var(--cl-text)" }}
                    >
                      {item.contract_title}
                    </Link>
                    <StatusPill status={statusLabel(item)} tone={statusTone(item)} />
                  </div>
                  <div style={{ fontSize: 12, color: "var(--cl-text-muted)", marginTop: 3 }}>
                    <span className="font-mono-meta">{item.contract_number}</span> ·{" "}
                    {item._kind === "signature"
                      ? "Signature"
                      : item.review_type === "review"
                        ? "Review"
                        : "Approval"}{" "}
                    · {item.title}
                    {item._kind === "signature" && item.is_my_turn
                      ? " · Check your email link to sign"
                      : item.requested_by_name
                        ? ` · from ${item.requested_by_name}`
                        : ""}
                  </div>
                </div>
                <Space size={6}>
                  {item._kind === "signature" && item.is_my_turn ? (
                    <Button
                      type="primary"
                      size="small"
                      onClick={async () => {
                        try {
                          const res = await apiRequest(
                            `/signatures/requests/${item.signature_request_id}/my-signing-link`,
                            { method: "POST" }
                          );
                          if (res?.signing_url) window.location.href = res.signing_url;
                        } catch {}
                      }}
                    >
                      Sign Now
                    </Button>
                  ) : null}
                  <Link href={`/contracts/${item.contract_id}`}>
                    <Button
                      type={
                        item._kind !== "signature" && item.is_my_turn ? "primary" : "default"
                      }
                      size="small"
                      icon={<ArrowRight size={13} />}
                      iconPlacement="end"
                    >
                      {item._kind !== "signature" && item.is_my_turn ? "Review" : "View"}
                    </Button>
                  </Link>
                </Space>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
      <PageHeader
        title="Dashboard"
        subtitle="Portfolio activity, pending assignments, and upcoming expiries."
        actions={
          <Space size={8}>
            <Link href="/reports">
              <Button>View Reports</Button>
            </Link>
            <Link href="/contracts?new=1">
              <Button type="primary" icon={<Plus size={14} />}>
                New Contract
              </Button>
            </Link>
          </Space>
        }
      />

      {/* Unified hairline-divided KPI Strip */}
      <div className="cl-kpi-strip">
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Total contracts</span>
          <span className="cl-kpi-value">{summary.total_contracts}</span>
          <span className="cl-kpi-meta">{summary.active_contracts} active executed</span>
        </div>
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Portfolio value</span>
          <span className="cl-kpi-value">
            {formatCurrency(summary.total_portfolio_value || 0, "INR")}
          </span>
          <span className="cl-kpi-meta">Drafts and active agreements</span>
        </div>
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Pending assignments</span>
          <span className="cl-kpi-value">{summary.pending_approvals}</span>
          <span className="cl-kpi-meta">Awaiting review or approval</span>
        </div>
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Expiring in 30 days</span>
          <span className="cl-kpi-value">{summary.expiring_30d}</span>
          <span className="cl-kpi-meta">{summary.open_obligations} open obligations</span>
        </div>
      </div>

      {/* Actionable Queue when items await the logged-in user */}
      {pendingItems.length > 0 ? (
        <div className="cl-panel">
          <div className="cl-panel-header">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <h2 className="cl-panel-title">Assigned to you</h2>
              <span className="cl-count-pill">{pendingItems.length}</span>
            </div>
          </div>
          {pendingItems.map((item) => (
            <div key={item.decision_id} className="cl-list-row">
              <div style={{ minWidth: 0 }}>
                <Link
                  href={`/contracts/${item.contract_id}`}
                  style={{ fontWeight: 500, fontSize: 13, color: "var(--cl-text)" }}
                >
                  {item.contract_title}
                </Link>
                <div style={{ fontSize: 12, color: "var(--cl-text-muted)", marginTop: 2 }}>
                  <span className="font-mono-meta">{item.contract_number}</span> ·{" "}
                  {item.review_type === "review" ? "Review" : "Approval"} · {item.title}
                </div>
              </div>
              <Link href={`/contracts/${item.contract_id}`}>
                <Button size="small" icon={<ArrowRight size={13} />} iconPlacement="end">
                  Open
                </Button>
              </Link>
            </div>
          ))}
        </div>
      ) : null}

      {/* Swiss 4-column content grid — borders lock cleanly to KPI strip above */}
      <div className="cl-dashboard-grid">
        {/* Primary (3 cols = 75%): Recent Contracts */}
        <div className="cl-panel cl-dashboard-main">
          <div className="cl-panel-header">
            <h2 className="cl-panel-title">Recent contracts</h2>
            <Link href="/contracts" style={{ fontSize: 12.5, fontWeight: 500 }}>
              All contracts
            </Link>
          </div>

          {recentContractsQuery.isLoading ? (
            <div style={{ padding: 48, textAlign: "center", flex: 1 }}>
              <Spin />
            </div>
          ) : recentContracts.length === 0 ? (
            <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <EmptyState
                title="No contracts yet"
                description="Create your first contract from a template or blank document."
                action={
                  <Link href="/contracts?new=1">
                    <Button type="primary" size="small" icon={<Plus size={13} />}>
                      New Contract
                    </Button>
                  </Link>
                }
              />
            </div>
          ) : (
            <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
              {/* Desktop table layout */}
              <div className="cl-recent-desktop">
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "120px minmax(0, 1fr) 136px 104px",
                    gap: 16,
                    padding: "10px 18px",
                    background: "var(--cl-surface-subtle)",
                    borderBottom: "1px solid var(--cl-border-subtle)",
                    fontSize: 12,
                    fontWeight: 500,
                    color: "var(--cl-text-muted)",
                  }}
                >
                  <span>ID</span>
                  <span>Agreement</span>
                  <span>Stage</span>
                  <span style={{ textAlign: "right" }}>Value</span>
                </div>
                {recentContracts.map((r) => {
                  const cp = (r.parties || []).find((p) => p.party_role !== "internal");
                  return (
                    <Link
                      key={r.id}
                      href={`/contracts/${r.id}`}
                      className="cl-list-row"
                      style={{
                        display: "grid",
                        gridTemplateColumns: "120px minmax(0, 1fr) 136px 104px",
                        gap: 16,
                        padding: "13px 18px",
                        borderBottom: "1px solid var(--cl-border-subtle)",
                        color: "inherit",
                      }}
                    >
                      <span
                        className="font-mono-meta"
                        style={{ color: "var(--cl-text-muted)" }}
                      >
                        {r.contract_number}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontWeight: 500,
                            fontSize: 13,
                            color: "var(--cl-text)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {r.title}
                        </div>
                        <div
                          style={{
                            fontSize: 12,
                            color: "var(--cl-text-muted)",
                            marginTop: 1,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {cp?.counterparty_name || r.category_name || "—"}
                        </div>
                      </div>
                      <div>
                        <StatusPill
                          status={r.stopped_at ? "Stopped" : r.status_name}
                          tone={
                            r.stopped_at ? "warning" : r.status_color_token || "neutral"
                          }
                        />
                      </div>
                      <span
                        className="font-mono-meta"
                        style={{
                          textAlign: "right",
                          color: r.contract_value
                            ? "var(--cl-text)"
                            : "var(--cl-text-muted)",
                        }}
                      >
                        {r.contract_value
                          ? formatCurrency(r.contract_value, r.currency || "INR")
                          : "—"}
                      </span>
                    </Link>
                  );
                })}
              </div>

              {/* Mobile card list (zero horizontal scroll) */}
              <div className="cl-recent-mobile">
                {recentContracts.map((r) => {
                  const cp = (r.parties || []).find((p) => p.party_role !== "internal");
                  return (
                    <Link
                      key={r.id}
                      href={`/contracts/${r.id}`}
                      className="cl-list-row"
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "stretch",
                        gap: 6,
                        color: "inherit",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontWeight: 600,
                              fontSize: 13.5,
                              color: "var(--cl-text)",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {r.title}
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: "var(--cl-text-muted)",
                              marginTop: 2,
                            }}
                          >
                            <span className="font-mono-meta">{r.contract_number}</span>
                            {" · "}
                            {cp?.counterparty_name || r.category_name || "—"}
                          </div>
                        </div>
                        <StatusPill
                          status={r.stopped_at ? "Stopped" : r.status_name}
                          tone={
                            r.stopped_at ? "warning" : r.status_color_token || "neutral"
                          }
                        />
                      </div>
                      <div
                        className="font-mono-meta"
                        style={{
                          fontSize: 12,
                          color: r.contract_value
                            ? "var(--cl-text-secondary)"
                            : "var(--cl-text-muted)",
                        }}
                      >
                        {r.contract_value
                          ? formatCurrency(r.contract_value, r.currency || "INR")
                          : "No value"}
                      </div>
                    </Link>
                  );
                })}
              </div>

              <div
                className="cl-table-footer"
                style={{ marginTop: "auto" }}
              >
                <span className="cl-tabular">
                  Showing {recentContracts.length}{" "}
                  {recentContracts.length === 1 ? "agreement" : "agreements"}
                </span>
                <Link href="/contracts" style={{ fontSize: 12, fontWeight: 500 }}>
                  View repository
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Right Rail (1 col = 25%): Real Stage Breakdown & Top Counterparties */}
        <div className="cl-dashboard-rail">
          <div className="cl-panel">
            <div className="cl-panel-header">
              <h2 className="cl-panel-title">Contracts by stage</h2>
            </div>
            <div className="cl-panel-body" style={{ display: "flex", flexDirection: "column", gap: 13 }}>
              {byStatus.length === 0 ? (
                <div style={{ fontSize: 12.5, color: "var(--cl-text-muted)" }}>
                  No stage data yet.
                </div>
              ) : (
                byStatus.map((s) => {
                  const pct = s.count > 0 ? Math.max(6, Math.round((s.count / maxStageCount) * 100)) : 0;
                  const fillColor =
                    s.color_token === "info" || s.color_token === "accent" || s.color_token === "primary"
                      ? "var(--cl-primary)"
                      : s.color_token === "success"
                        ? "var(--cl-success-text)"
                        : s.color_token === "warning"
                          ? "var(--cl-warning-text)"
                          : "var(--cl-text-muted)";
                  return (
                    <div key={s.status_name} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          fontSize: 12.5,
                        }}
                      >
                        <span style={{ fontWeight: 500, color: "var(--cl-text)" }}>
                          {s.status_name}
                        </span>
                        <span className="font-mono-meta" style={{ color: "var(--cl-text-muted)" }}>
                          {s.count}
                        </span>
                      </div>
                      <div className="cl-bar-track">
                        <div
                          className="cl-bar-fill"
                          style={{ width: `${pct}%`, background: fillColor }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="cl-panel">
            <div className="cl-panel-header">
              <h2 className="cl-panel-title">Top organizations</h2>
              <Link href="/counterparties" style={{ fontSize: 12.5, fontWeight: 500 }}>
                View all
              </Link>
            </div>
            {topCounterparties.length === 0 ? (
              <div
                className="cl-panel-body"
                style={{ fontSize: 12.5, color: "var(--cl-text-muted)" }}
              >
                No external party agreements yet.
              </div>
            ) : (
              topCounterparties.map((cp) => (
                <Link
                  key={cp.id}
                  href={`/counterparties/${cp.id}`}
                  className="cl-list-row"
                  style={{ color: "inherit", padding: "12px 16px" }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 500,
                        color: "var(--cl-text)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {cp.counterparty_name}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                      {cp.contract_count}{" "}
                      {cp.contract_count === 1 ? "agreement" : "agreements"}
                    </div>
                  </div>
                  <span
                    className="font-mono-meta"
                    style={{ color: "var(--cl-text)", flexShrink: 0 }}
                  >
                    {cp.total_value
                      ? formatCurrency(cp.total_value, "INR")
                      : "—"}
                  </span>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
