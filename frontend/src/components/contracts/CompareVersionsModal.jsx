"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Empty, Modal, Segmented, Select, Space, Spin, Switch, Tag, Tooltip } from "antd";
import {
  ArrowLeftRight,
  ArrowRight,
  Eye,
  FileText,
  Image as ImageIcon,
  Palette,
  X,
} from "lucide-react";
import { apiRequest } from "@/services/apiClient";
import { useToast } from "@/components/toast-provider";
import { StatusBadge } from "@/components/status-badge";

const VisualPdfDiff = dynamic(
  () => import("@/components/documents/VisualPdfDiffClient"),
  {
    ssr: false,
    loading: () => (
      <div style={{ padding: 48, textAlign: "center" }}>
        <Spin />
      </div>
    ),
  }
);

function isHexColor(val) {
  return typeof val === "string" && /^#[0-9A-Fa-f]{6}$/.test(val);
}

function ColorSwatch({ value }) {
  if (!value) return null;
  if (isHexColor(value)) {
    return (
      <span
        style={{
          display: "inline-block",
          width: 11,
          height: 11,
          borderRadius: 3,
          background: value,
          border: "1px solid rgba(128,128,128,0.4)",
          verticalAlign: "-1px",
          marginRight: 5,
        }}
      />
    );
  }
  return null;
}

export function CompareVersionsModal({
  open,
  onClose,
  documentId,
  versions = [],
  initialFrom = 1,
  initialTo = 2,
}) {
  return (
    <Modal
      open={open}
      onCancel={onClose}
      title="Compare Versions"
      width="min(96vw, 1340px)"
      centered
      closeIcon={<X size={16} />}
      destroyOnHidden
      styles={{ body: { paddingTop: 10 } }}
      footer={[
        <Button key="close" onClick={onClose}>
          Close
        </Button>,
      ]}
    >
      {open ? (
        <CompareVersionsInner
          key={`${documentId}-${initialFrom}-${initialTo}`}
          documentId={documentId}
          versions={versions}
          initialFrom={initialFrom}
          initialTo={initialTo}
        />
      ) : null}
    </Modal>
  );
}

function CompareVersionsInner({
  documentId,
  versions = [],
  initialFrom = 1,
  initialTo = 2,
}) {
  const { notify } = useToast();
  const [fromVer, setFromVer] = useState(initialFrom);
  const [toVer, setToVer] = useState(initialTo);
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState(null);
  const [activeTab, setActiveTab] = useState("visual"); // visual | formatting | text
  const [changesOnly, setChangesOnly] = useState(true);
  const [visualSummary, setVisualSummary] = useState(null);

  const runDiff = useCallback(
    async (f, t) => {
      if (!documentId || !f || !t) return;
      setLoading(true);
      setVisualSummary(null);
      try {
        const res = await apiRequest(
          `/documents/${documentId}/compare?from_version=${f}&to_version=${t}`
        );
        setResult(res);
        // Smart default tab: prefer Visual Compare when PDFs exist, otherwise Formatting or Text
        if (res.from_pdf_url && res.to_pdf_url) {
          setActiveTab("visual");
        } else if ((res.format_changes || []).length > 0 || (res.asset_changes || []).length > 0) {
          setActiveTab("formatting");
        } else {
          setActiveTab("text");
        }
      } catch (err) {
        notify({
          title: "Comparison failed",
          description: err.message,
          tone: "danger",
        });
      } finally {
        setLoading(false);
      }
    },
    [documentId, notify]
  );

  // Auto-run diff on mount
  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (!documentId || !initialFrom || !initialTo) {
        if (!cancelled) setLoading(false);
        return;
      }
      try {
        const res = await apiRequest(
          `/documents/${documentId}/compare?from_version=${initialFrom}&to_version=${initialTo}`
        );
        if (cancelled) return;
        setResult(res);
        if (res.from_pdf_url && res.to_pdf_url) {
          setActiveTab("visual");
        } else if ((res.format_changes || []).length > 0 || (res.asset_changes || []).length > 0) {
          setActiveTab("formatting");
        } else {
          setActiveTab("text");
        }
      } catch (err) {
        if (!cancelled) {
          notify({
            title: "Comparison failed",
            description: err.message,
            tone: "danger",
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [documentId, initialFrom, initialTo, notify]);

  const handleSummaryChange = useCallback((summary) => {
    setVisualSummary(summary);
  }, []);

  const versionOptions = useMemo(
    () =>
      versions.map((ver) => ({
        value: ver.version_number,
        label: `v${ver.version_number}${ver.original_filename ? ` · ${ver.original_filename}` : ""}`,
      })),
    [versions]
  );

  const formatChanges = result?.format_changes || [];
  const assetChanges = result?.asset_changes || [];
  const formatCount = formatChanges.length + assetChanges.length;
  const pageCountChanged =
    result &&
    result.from_page_count != null &&
    result.to_page_count != null &&
    result.from_page_count !== result.to_page_count;

  const hunks = useMemo(() => {
    const all = result?.hunks || [];
    if (!changesOnly) return all;
    return all.filter((h) => h.op !== "equal");
  }, [result, changesOnly]);

  const isTrulyIdentical =
    result &&
    result.additions === 0 &&
    result.deletions === 0 &&
    formatCount === 0 &&
    !pageCountChanged &&
    (!visualSummary || visualSummary.changedPages === 0);

  return (
    <div>
      {/* Top Controls */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 14,
          paddingBottom: 12,
          borderBottom: "1px solid var(--cl-border-subtle)",
        }}
      >
        <Space wrap size={8}>
          <Select
            style={{ minWidth: 165 }}
            value={fromVer}
            onChange={(val) => setFromVer(Number(val))}
            options={versionOptions}
            aria-label="Baseline version"
          />
          <Tooltip title="Swap versions">
            <Button
              size="small"
              icon={<ArrowLeftRight size={14} />}
              onClick={() => {
                const nextFrom = toVer;
                const nextTo = fromVer;
                setFromVer(nextFrom);
                setToVer(nextTo);
                runDiff(nextFrom, nextTo);
              }}
            />
          </Tooltip>
          <Select
            style={{ minWidth: 165 }}
            value={toVer}
            onChange={(val) => setToVer(Number(val))}
            options={versionOptions}
            aria-label="Compared version"
          />
          <Button
            type="primary"
            loading={loading}
            onClick={() => runDiff(fromVer, toVer)}
          >
            Run Diff
          </Button>
        </Space>

        {result ? (
          <Segmented
            value={activeTab}
            onChange={setActiveTab}
            options={[
              {
                value: "visual",
                disabled: !result.from_pdf_url || !result.to_pdf_url,
                label: (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Eye size={14} /> Visual Compare
                    {visualSummary?.changedPages > 0 ? (
                      <Tag
                        color="orange"
                        style={{ margin: 0, fontSize: 10.5, lineHeight: "16px", padding: "0 5px" }}
                      >
                        {visualSummary.changedPages}p
                      </Tag>
                    ) : null}
                  </span>
                ),
              },
              {
                value: "formatting",
                label: (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Palette size={14} /> Formatting
                    <Tag
                      color={formatCount > 0 ? "orange" : "default"}
                      style={{ margin: 0, fontSize: 10.5, lineHeight: "16px", padding: "0 5px" }}
                    >
                      {formatCount}
                    </Tag>
                  </span>
                ),
              },
              {
                value: "text",
                label: (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <FileText size={14} /> Text Diff
                    <Tag
                      color={result.additions + result.deletions > 0 ? "blue" : "default"}
                      style={{ margin: 0, fontSize: 10.5, lineHeight: "16px", padding: "0 5px" }}
                    >
                      {result.additions + result.deletions}
                    </Tag>
                  </span>
                ),
              },
            ]}
          />
        ) : null}
      </div>

      {/* Loading */}
      {loading ? (
        <div style={{ padding: 64, textAlign: "center" }}>
          <Spin size="large" />
          <div style={{ marginTop: 12, fontSize: 13, color: "var(--cl-text-muted)" }}>
            Comparing text, DOCX formatting, and rendered pages…
          </div>
        </div>
      ) : null}

      {/* Results */}
      {!loading && result ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {/* Summary Strip */}
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <StatusBadge tone={result.additions > 0 ? "success" : "neutral"}>
              +{result.additions} added
            </StatusBadge>
            <StatusBadge tone={result.deletions > 0 ? "danger" : "neutral"}>
              −{result.deletions} removed
            </StatusBadge>
            <StatusBadge tone={formatCount > 0 ? "warning" : "neutral"}>
              {formatCount} formatting {formatCount === 1 ? "change" : "changes"}
            </StatusBadge>
            {pageCountChanged ? (
              <StatusBadge tone="info">
                Pages: {result.from_page_count} → {result.to_page_count}
              </StatusBadge>
            ) : null}
            {visualSummary ? (
              <StatusBadge tone={visualSummary.changedPages > 0 ? "warning" : "success"}>
                {visualSummary.changedPages} of {visualSummary.totalPages}{" "}
                {visualSummary.totalPages === 1 ? "page" : "pages"} visually changed
              </StatusBadge>
            ) : null}
            {isTrulyIdentical ? (
              <StatusBadge tone="success">Identical documents</StatusBadge>
            ) : null}
          </div>

          {/* Tab 1: Visual Compare */}
          {activeTab === "visual" ? (
            <VisualPdfDiff
              fromPdfUrl={result.from_pdf_url}
              toPdfUrl={result.to_pdf_url}
              fromLabel={`v${result.from_version}`}
              toLabel={`v${result.to_version}`}
              onSummaryChange={handleSummaryChange}
            />
          ) : null}

          {/* Tab 2: Formatting & Style Changes */}
          {activeTab === "formatting" ? (
            <div style={{ maxHeight: "64vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
              {assetChanges.length > 0 ? (
                <div className="cl-panel">
                  <div className="cl-panel-header">
                    <span className="cl-panel-title" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <ImageIcon size={14} /> Embedded Images & Media
                    </span>
                  </div>
                  <div className="cl-panel-body" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {assetChanges.map((item, idx) => (
                      <div key={idx} style={{ fontSize: 13, color: "var(--cl-text)" }}>
                        • {item}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {formatChanges.length === 0 && assetChanges.length === 0 ? (
                <div className="cl-panel" style={{ padding: 40 }}>
                  <Empty
                    description="No font, color, size, alignment, spacing, or media formatting changes detected between these versions."
                  />
                </div>
              ) : (
                <div className="cl-panel">
                  <div className="cl-panel-header">
                    <span className="cl-panel-title">
                      Style & Layout Changes ({formatChanges.length})
                    </span>
                    <span style={{ fontSize: 11.5, color: "var(--cl-text-muted)" }}>
                      Detected directly from DOCX XML (body, tables, headers & footers)
                    </span>
                  </div>
                  <div>
                    {formatChanges.map((f, idx) => (
                      <div
                        key={idx}
                        style={{
                          padding: "12px 16px",
                          borderBottom:
                            idx < formatChanges.length - 1
                              ? "1px solid var(--cl-border-subtle)"
                              : "none",
                          display: "flex",
                          flexDirection: "column",
                          gap: 8,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                          }}
                        >
                          <span
                            className="font-mono-meta"
                            style={{ fontSize: 11.5, color: "var(--cl-text-muted)" }}
                          >
                            {f.scope}
                          </span>
                          <Tag style={{ margin: 0, fontSize: 11 }}>
                            {f.kind === "paragraph" ? "Paragraph style" : "Text formatting"}
                          </Tag>
                        </div>

                        <div
                          style={{
                            fontSize: 13,
                            color: "var(--cl-text)",
                            padding: "6px 10px",
                            borderRadius: 6,
                            background: "var(--cl-surface-subtle)",
                            borderLeft: "2px solid #ea580c",
                            wordBreak: "break-word",
                          }}
                        >
                          {f.snippet}
                        </div>

                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                          {(f.changes || []).map((c, ci) => (
                            <div
                              key={ci}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                padding: "3px 9px",
                                borderRadius: 6,
                                border: "1px solid var(--cl-border)",
                                background: "var(--cl-surface)",
                                fontSize: 12,
                              }}
                            >
                              <span style={{ color: "var(--cl-text-muted)", fontWeight: 500 }}>
                                {c.label}:
                              </span>
                              <span
                                className="font-mono-meta"
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  color: "var(--cl-danger-text)",
                                  textDecoration: "line-through",
                                }}
                              >
                                <ColorSwatch value={c.from_value} />
                                {c.from_value}
                              </span>
                              <ArrowRight size={11} style={{ color: "var(--cl-text-muted)" }} />
                              <span
                                className="font-mono-meta"
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  color: "var(--cl-success-text)",
                                  fontWeight: 600,
                                }}
                              >
                                <ColorSwatch value={c.to_value} />
                                {c.to_value}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {/* Tab 3: Word-level Text Diff */}
          {activeTab === "text" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontSize: 12,
                  color: "var(--cl-text-muted)",
                }}
              >
                <span>Inline word-level text differences</span>
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    cursor: "pointer",
                  }}
                >
                  <Switch size="small" checked={changesOnly} onChange={setChangesOnly} />
                  Changes only
                </label>
              </div>

              <div
                className="font-mono-meta"
                style={{
                  border: "1px solid var(--cl-border)",
                  borderRadius: 8,
                  background: "var(--cl-surface-subtle)",
                  padding: "8px 0",
                  maxHeight: "60vh",
                  overflowY: "auto",
                  fontSize: 12.5,
                  lineHeight: 1.65,
                }}
              >
                {hunks.length === 0 ? (
                  <div style={{ textAlign: "center", padding: 36, color: "var(--cl-text-muted)" }}>
                    No text differences detected.
                    {formatCount > 0 ? (
                      <div style={{ marginTop: 8 }}>
                        <Button size="small" type="link" onClick={() => setActiveTab("formatting")}>
                          View {formatCount} formatting {formatCount === 1 ? "change" : "changes"} →
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  hunks.map((h, i) => {
                    if (h.op === "equal") {
                      return (h.from_lines || []).map((ln, idx) => (
                        <div
                          key={`eq-${i}-${idx}`}
                          style={{ padding: "1px 14px", color: "var(--cl-text-muted)" }}
                        >
                          {"  "}
                          {ln}
                        </div>
                      ));
                    }

                    if (h.op === "replace" && (h.word_diffs || []).length > 0) {
                      const pairCount = Math.min(
                        (h.from_lines || []).length,
                        (h.to_lines || []).length,
                        h.word_diffs.length
                      );
                      return (
                        <div key={`rep-${i}`}>
                          {Array.from({ length: pairCount }).map((_, k) => (
                            <div key={`pair-${i}-${k}`}>
                              <div
                                style={{
                                  background: "rgba(185, 28, 28, 0.10)",
                                  color: "var(--cl-danger-text)",
                                  padding: "2px 14px",
                                  whiteSpace: "pre-wrap",
                                  wordBreak: "break-word",
                                }}
                              >
                                −{" "}
                                {h.word_diffs[k].map((tok, ti) =>
                                  tok.op === "equal" ? (
                                    <span key={ti}>{tok.text}</span>
                                  ) : tok.op === "delete" ? (
                                    <mark
                                      key={ti}
                                      style={{
                                        background: "rgba(220, 38, 38, 0.28)",
                                        color: "inherit",
                                        borderRadius: 3,
                                        padding: "0 2px",
                                        textDecoration: "line-through",
                                      }}
                                    >
                                      {tok.text}
                                    </mark>
                                  ) : null
                                )}
                              </div>
                              <div
                                style={{
                                  background: "rgba(4, 120, 87, 0.10)",
                                  color: "var(--cl-success-text)",
                                  padding: "2px 14px",
                                  whiteSpace: "pre-wrap",
                                  wordBreak: "break-word",
                                }}
                              >
                                +{" "}
                                {h.word_diffs[k].map((tok, ti) =>
                                  tok.op === "equal" ? (
                                    <span key={ti}>{tok.text}</span>
                                  ) : tok.op === "insert" ? (
                                    <mark
                                      key={ti}
                                      style={{
                                        background: "rgba(5, 150, 105, 0.28)",
                                        color: "inherit",
                                        borderRadius: 3,
                                        padding: "0 2px",
                                        fontWeight: 600,
                                      }}
                                    >
                                      {tok.text}
                                    </mark>
                                  ) : null
                                )}
                              </div>
                            </div>
                          ))}
                          {(h.from_lines || []).slice(pairCount).map((ln, idx) => (
                            <div
                              key={`rf-${i}-${idx}`}
                              style={{
                                background: "rgba(185, 28, 28, 0.12)",
                                color: "var(--cl-danger-text)",
                                padding: "2px 14px",
                              }}
                            >
                              − {ln}
                            </div>
                          ))}
                          {(h.to_lines || []).slice(pairCount).map((ln, idx) => (
                            <div
                              key={`rt-${i}-${idx}`}
                              style={{
                                background: "rgba(4, 120, 87, 0.12)",
                                color: "var(--cl-success-text)",
                                padding: "2px 14px",
                              }}
                            >
                              + {ln}
                            </div>
                          ))}
                        </div>
                      );
                    }

                    return (
                      <div key={`h-${i}`}>
                        {(h.op === "delete" || h.op === "replace")
                          ? (h.from_lines || []).map((ln, idx) => (
                              <div
                                key={`f-${i}-${idx}`}
                                style={{
                                  background: "rgba(185, 28, 28, 0.12)",
                                  color: "var(--cl-danger-text)",
                                  padding: "2px 14px",
                                  whiteSpace: "pre-wrap",
                                  wordBreak: "break-word",
                                }}
                              >
                                − {ln}
                              </div>
                            ))
                          : null}
                        {(h.op === "insert" || h.op === "replace")
                          ? (h.to_lines || []).map((ln, idx) => (
                              <div
                                key={`t-${i}-${idx}`}
                                style={{
                                  background: "rgba(4, 120, 87, 0.12)",
                                  color: "var(--cl-success-text)",
                                  padding: "2px 14px",
                                  whiteSpace: "pre-wrap",
                                  wordBreak: "break-word",
                                }}
                              >
                                + {ln}
                              </div>
                            ))
                          : null}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : null}

          {!result.from_pdf_url || !result.to_pdf_url ? (
            <Alert
              type="info"
              showIcon
              title="Visual PDF comparison is available once both versions have rendered PDF previews."
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
