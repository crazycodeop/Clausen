"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Button, Space } from "antd";
import { ArrowRight, CheckSquare, FileDiff, FileText, MessageSquare, ShieldAlert, Sparkles } from "lucide-react";
import { ContractRelationships } from "@/components/contracts/ContractRedlineAndLinks";
import { StatusBadge } from "@/components/status-badge";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export function ContractOverviewPanel({
  contract,
  canWrite = false,
  onNavigate,
  onOpenAi,
}) {
  const { activeOrganizationId, isAuthenticated } = useAuth();
  const cid = contract?.id;

  const oblQuery = useQuery({
    queryKey: ["contract-obligations", activeOrganizationId, cid],
    queryFn: () => apiRequest(`/obligations?contract_id=${cid}`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(cid),
  });

  const riskQuery = useQuery({
    queryKey: ["contract-risks", activeOrganizationId, cid],
    queryFn: () => apiRequest(`/contracts/${cid}/risk-assessments`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(cid),
  });

  const redlineQuery = useQuery({
    queryKey: ["contract-redlines", activeOrganizationId, cid],
    queryFn: () => apiRequest(`/contracts/${cid}/redline-reviews`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(cid),
  });

  const obligations = oblQuery.data || [];
  const openObl = obligations.filter((o) => o.status !== "completed" && o.status !== "waived").length;
  const latestRisk = (riskQuery.data || [])[0] || null;
  const openRisks = (latestRisk?.findings || []).filter((f) => f.status === "open").length;
  const redlines = redlineQuery.data || [];
  const activeRedlines = redlines.filter((r) => r.status === "in_review").length;

  const allContacts = contract?.contacts || [];
  const parties = contract?.parties || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Summary Cards linking to Dedicated Modules */}
      <div className="cl-two-col">
        <div className="cl-panel">
          <div className="cl-panel-header">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <CheckSquare size={14} style={{ color: "var(--cl-primary)" }} />
              <h2 className="cl-panel-title">Obligations</h2>
              <span className="cl-count-pill">{obligations.length}</span>
            </div>
            <Link href="/obligations">
              <Button size="small" type="link" style={{ padding: 0 }}>
                View all <ArrowRight size={12} />
              </Button>
            </Link>
          </div>
          <div className="cl-panel-body" style={{ fontSize: 13, color: "var(--cl-text-muted)" }}>
            {obligations.length === 0
              ? "No obligations tracked yet for this contract."
              : `${openObl} open of ${obligations.length} total obligation(s).`}
          </div>
        </div>

        <div className="cl-panel">
          <div className="cl-panel-header">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <ShieldAlert size={14} style={{ color: "var(--cl-primary)" }} />
              <h2 className="cl-panel-title">Risk & Compliance</h2>
              {latestRisk ? (
                <StatusBadge
                  tone={
                    latestRisk.overall_risk_level === "critical" ||
                    latestRisk.overall_risk_level === "high"
                      ? "danger"
                      : "warning"
                  }
                >
                  {latestRisk.overall_risk_level}
                </StatusBadge>
              ) : null}
            </div>
            <Link href="/risk-compliance">
              <Button size="small" type="link" style={{ padding: 0 }}>
                View all <ArrowRight size={12} />
              </Button>
            </Link>
          </div>
          <div className="cl-panel-body" style={{ fontSize: 13, color: "var(--cl-text-muted)" }}>
            {!latestRisk
              ? "No risk assessment run yet."
              : `${openRisks} open finding(s) in latest assessment.`}
          </div>
        </div>

        <div className="cl-panel">
          <div className="cl-panel-header">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <FileDiff size={14} style={{ color: "var(--cl-primary)" }} />
              <h2 className="cl-panel-title">Redline Reviews</h2>
              <span className="cl-count-pill">{redlines.length}</span>
            </div>
            <Link href="/redline-reviews">
              <Button size="small" type="link" style={{ padding: 0 }}>
                Open queue <ArrowRight size={12} />
              </Button>
            </Link>
          </div>
          <div className="cl-panel-body" style={{ fontSize: 13, color: "var(--cl-text-muted)" }}>
            {redlines.length === 0
              ? "No external party redline submissions uploaded."
              : `${activeRedlines} active review(s) awaiting decision.`}
          </div>
        </div>

        <div className="cl-panel">
          <div className="cl-panel-header">
            <h2 className="cl-panel-title">Quick Workspace Actions</h2>
          </div>
          <div className="cl-panel-body">
            <Space wrap size={8}>
              <Button
                size="small"
                icon={<FileText size={13} />}
                onClick={() => onNavigate?.("workspace")}
              >
                Open Document
              </Button>
              <Button
                size="small"
                icon={<MessageSquare size={13} />}
                onClick={() => onNavigate?.("collaboration")}
              >
                Collaboration
              </Button>
              <Button
                size="small"
                type="primary"
                icon={<Sparkles size={13} />}
                onClick={() => onOpenAi?.()}
              >
                Ask AI Assistant
              </Button>
            </Space>
          </div>
        </div>
      </div>

      {/* Compact Parties Summary */}
      <div className="cl-panel">
        <div className="cl-panel-header">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <h2 className="cl-panel-title">Parties & Signatories</h2>
            <span className="cl-count-pill">{allContacts.length}</span>
          </div>
          {canWrite ? (
            <Link href="/counterparties" style={{ fontSize: 12.5 }}>
              Manage organizations
            </Link>
          ) : null}
        </div>
        {allContacts.length === 0 && parties.length === 0 ? (
          <div className="cl-panel-body" style={{ fontSize: 12.5, color: "var(--cl-text-muted)" }}>
            No parties or signatories attached yet.
          </div>
        ) : (
          allContacts.map((c) => (
            <div key={c.id} className="cl-list-row" style={{ flexWrap: "wrap", gap: 8 }}>
              <div style={{ minWidth: 0, flex: "1 1 200px" }}>
                <div style={{ fontWeight: 500, fontSize: 13 }}>{c.full_name}</div>
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--cl-text-muted)",
                    overflowWrap: "anywhere",
                  }}
                >
                  {c.organization_name || "—"} · {c.email || "—"}
                  {c.phone ? ` · ${c.phone}` : ""}
                </div>
              </div>
              <StatusBadge
                tone={
                  String(c.role_in_contract || "").includes("internal")
                    ? "info"
                    : "neutral"
                }
              >
                {String(c.role_in_contract || "").includes("internal")
                  ? "Internal Signatory"
                  : "External Signatory"}
              </StatusBadge>
            </div>
          ))
        )}
      </div>

      {/* Related Contracts */}
      <ContractRelationships contractId={cid} canWrite={canWrite} />
    </div>
  );
}
