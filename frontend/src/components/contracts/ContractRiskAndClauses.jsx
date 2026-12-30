"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Input, Modal, Segmented, Space, Spin } from "antd";
import { ChevronDown, ChevronRight, Sparkles, X } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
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

export function ContractRiskAndClauses({ contractId }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { activeOrganizationId, isAuthenticated } = useAuth();

  const [section, setSection] = useState("risks"); // "risks" | "clauses"
  const [runningRisk, setRunningRisk] = useState(false);
  const [runningClause, setRunningClause] = useState(false);
  const [clauseResults, setClauseResults] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [dismissTarget, setDismissTarget] = useState(null);
  const [dismissReason, setDismissReason] = useState("");

  const riskQuery = useQuery({
    queryKey: ["contract-risks", activeOrganizationId, contractId],
    queryFn: () => apiRequest(`/contracts/${contractId}/risk-assessments`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(contractId),
  });

  async function runRisk() {
    setRunningRisk(true);
    try {
      await apiRequest(`/contracts/${contractId}/risk-assessments/run`, {
        method: "POST",
      });
      queryClient.invalidateQueries({
        queryKey: ["contract-risks", activeOrganizationId, contractId],
      });
      notify({ title: "Risk assessment completed", tone: "success" });
    } catch (err) {
      notify({ title: "Risk assessment failed", description: err.message, tone: "danger" });
    } finally {
      setRunningRisk(false);
    }
  }

  async function runClauses() {
    setRunningClause(true);
    try {
      const res = await apiRequest(`/contracts/${contractId}/clauses/analyze`, {
        method: "POST",
      });
      setClauseResults(res);
      notify({ title: "Clause analysis complete", tone: "success" });
    } catch (err) {
      notify({ title: "Clause analysis failed", description: err.message, tone: "danger" });
    } finally {
      setRunningClause(false);
    }
  }

  async function updateFinding(findingId, status, reason = null) {
    try {
      await apiRequest(`/contracts/${contractId}/risk-findings/${findingId}`, {
        method: "PATCH",
        body: JSON.stringify({ status, dismiss_reason: reason }),
      });
      queryClient.invalidateQueries({
        queryKey: ["contract-risks", activeOrganizationId, contractId],
      });
      setDismissTarget(null);
      setDismissReason("");
      notify({ title: `Finding marked ${status}`, tone: "success" });
    } catch (err) {
      notify({ title: "Update failed", description: err.message, tone: "danger" });
    }
  }

  const assessments = riskQuery.data || [];
  const latest = assessments[0] || null;
  const findings = latest?.findings || [];
  const openCount = findings.filter((f) => f.status === "open").length;
  const clauseFindings = clauseResults?.findings || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <Segmented
          value={section}
          onChange={setSection}
          options={[
            { value: "risks", label: `Risk Assessment (${findings.length})` },
            { value: "clauses", label: `Clause Standards (${clauseFindings.length})` },
          ]}
        />
        {section === "risks" ? (
          <Button
            type="primary"
            size="small"
            icon={<Sparkles size={13} />}
            loading={runningRisk}
            onClick={runRisk}
          >
            Run Risk Assessment
          </Button>
        ) : (
          <Button
            type="primary"
            size="small"
            icon={<Sparkles size={13} />}
            loading={runningClause}
            onClick={runClauses}
          >
            Analyze Clauses
          </Button>
        )}
      </div>

      {section === "risks" ? (
        <div className="cl-panel">
          <div className="cl-panel-header">
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <h2 className="cl-panel-title">Findings</h2>
              <span className="cl-count-pill">{openCount} open</span>
              {latest ? (
                <StatusBadge tone={SEV_TONE[latest.overall_risk_level] || "neutral"}>
                  Overall: {latest.overall_risk_level}
                </StatusBadge>
              ) : null}
            </div>
            {latest?.created_at ? (
              <span style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                Last run {new Date(latest.created_at).toLocaleString()}
              </span>
            ) : null}
          </div>

          {riskQuery.isLoading ? (
            <div style={{ padding: 48, textAlign: "center" }}>
              <Spin />
            </div>
          ) : findings.length === 0 ? (
            <div style={{ padding: "36px 20px" }}>
              <EmptyState
                title="No risk assessment run yet"
                description="Click Run Risk Assessment to identify potential financial, legal, and operational risks."
              />
            </div>
          ) : (
            <>
              {latest?.summary ? (
                <div
                  style={{
                    padding: "12px 18px",
                    fontSize: 12.5,
                    lineHeight: 1.55,
                    color: "var(--cl-text-muted)",
                    borderBottom: "1px solid var(--cl-border-subtle)",
                  }}
                >
                  {latest.summary}
                </div>
              ) : null}

              {findings.map((f) => {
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
                        padding: "12px 18px",
                        color: "inherit",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          minWidth: 0,
                        }}
                      >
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
                            {f.category}
                            {f.confidence === "low" ? " · low certainty" : ""}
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
                          padding: "0 18px 14px 42px",
                          display: "flex",
                          flexDirection: "column",
                          gap: 10,
                        }}
                      >
                        <div style={{ fontSize: 13, lineHeight: 1.55, color: "var(--cl-text)" }}>
                          {f.explanation}
                        </div>
                        {f.relevant_clause ? (
                          <div style={{ fontSize: 12.5, color: "var(--cl-text-muted)" }}>
                            <strong>Clause reference:</strong> {f.relevant_clause}
                          </div>
                        ) : null}
                        {f.suggested_action ? (
                          <div style={{ fontSize: 12.5, color: "var(--cl-text-muted)" }}>
                            <strong>Suggested action:</strong> {f.suggested_action}
                          </div>
                        ) : null}
                        {f.dismiss_reason ? (
                          <div style={{ fontSize: 12.5, color: "var(--cl-text-muted)" }}>
                            <strong>Dismissed reason:</strong> {f.dismiss_reason}
                          </div>
                        ) : null}
                        <Space size={8} wrap style={{ paddingTop: 2 }}>
                          {f.status === "open" ? (
                            <>
                              <Button
                                size="small"
                                onClick={() => updateFinding(f.id, "acknowledged")}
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
                              onClick={() => updateFinding(f.id, "resolved")}
                            >
                              Mark Resolved
                            </Button>
                          ) : null}
                        </Space>
                      </div>
                    ) : null}
                  </div>
                );
              })}

              <div
                style={{
                  padding: "10px 18px",
                  fontSize: 11.5,
                  color: "var(--cl-text-muted)",
                }}
              >
                AI-assisted decision support only — verify findings with qualified legal counsel.
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="cl-panel">
          <div className="cl-panel-header">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <h2 className="cl-panel-title">Clause Standards Comparison</h2>
              <span className="cl-count-pill">{clauseFindings.length}</span>
            </div>
            {clauseResults ? (
              <span style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                {clauseResults.library_clauses_checked} library clause(s) checked
              </span>
            ) : null}
          </div>

          {!clauseResults ? (
            <div style={{ padding: "36px 20px" }}>
              <EmptyState
                title="No clause analysis run yet"
                description="Click Analyze Clauses to check deviations and missing clauses against your approved Clause Library."
              />
            </div>
          ) : clauseFindings.length === 0 ? (
            <div style={{ padding: "36px 20px" }}>
              <EmptyState
                title="No deviations found"
                description="This contract aligns with the approved clauses in your library."
              />
            </div>
          ) : (
            clauseFindings.map((cf, i) => (
              <div
                key={i}
                style={{
                  padding: "12px 18px",
                  borderBottom: "1px solid var(--cl-border-subtle)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontWeight: 500, fontSize: 13.5 }}>{cf.contract_clause}</span>
                  <StatusBadge tone={cf.finding_type === "missing" ? "warning" : "info"}>
                    {cf.finding_type}
                  </StatusBadge>
                </div>
                <div style={{ fontSize: 12.5, color: "var(--cl-text-muted)", lineHeight: 1.5 }}>
                  {cf.explanation}
                </div>
                {cf.suggestion ? (
                  <div style={{ fontSize: 12.5, color: "var(--cl-text)" }}>
                    <strong>Suggestion:</strong> {cf.suggestion}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
      )}

      <Modal
        open={Boolean(dismissTarget)}
        onCancel={() => {
          setDismissTarget(null);
          setDismissReason("");
        }}
        title="Dismiss Risk Finding"
        closeIcon={<X size={16} />}
        onOk={() => updateFinding(dismissTarget.id, "dismissed", dismissReason)}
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
