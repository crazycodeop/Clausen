"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Empty, Modal, Segmented, Select, Space, Spin, Switch, Tag, Tooltip } from "antd";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Eye,
  FileEdit,
  FileText,
  Image as ImageIcon,
  LayoutTemplate,
  Palette,
  RefreshCw,
  SkipForward,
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
  if (!isHexColor(value)) return null;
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

function statusTone(st) {
  if (st === "completed") return "success";
  if (st === "partial") return "warning";
  if (st === "failed") return "danger";
  return "neutral";
}

function statusLabel(name, st) {
  if (!st || st === "completed") return `${name}: ok`;
  return `${name}: ${st}`;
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
  const [requestError, setRequestError] = useState("");
  const [activeTab, setActiveTab] = useState("visual");
  const [changesOnly, setChangesOnly] = useState(true);
  const [visualSummary, setVisualSummary] = useState(null);
  const [activeHunkIdx, setActiveHunkIdx] = useState(0);
  const textScrollRef = useRef(null);
  const requestSeqRef = useRef(0);

  const pickDefaultTab = (res) => {
    if (res.from_pdf_url && res.to_pdf_url) return "visual";
    if (
      (res.format_changes || []).length > 0 ||
      (res.structure_changes || []).length > 0 ||
      (res.tracked_changes || []).length > 0 ||
      (res.asset_changes || []).length > 0
    ) {
      return "formatting";
    }
    return "text";
  };

  const runDiff = useCallback(
    async (f, t) => {
      if (!documentId || !f || !t) return;
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setRequestError("");
      setVisualSummary(null);
      setActiveHunkIdx(0);
      try {
        const res = await apiRequest(
          `/documents/${documentId}/compare?from_version=${f}&to_version=${t}`
        );
        if (seq !== requestSeqRef.current) return;
        setResult(res);
        setActiveTab(pickDefaultTab(res));
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        setRequestError(err.message || "Comparison request failed.");
        notify({
          title: "Comparison failed",
          description: err.message,
          tone: "danger",
        });
      } finally {
        if (seq === requestSeqRef.current) setLoading(false);
      }
    },
    [documentId, notify]
  );

  useEffect(() => {
    let cancelled = false;
    const seq = ++requestSeqRef.current;
    async function init() {
      if (!documentId || !initialFrom || !initialTo) {
        if (!cancelled) setLoading(false);
        return;
      }
      try {
        const res = await apiRequest(
          `/documents/${documentId}/compare?from_version=${initialFrom}&to_version=${initialTo}`
        );
        if (cancelled || seq !== requestSeqRef.current) return;
        setResult(res);
        setActiveTab(pickDefaultTab(res));
      } catch (err) {
        if (!cancelled && seq === requestSeqRef.current) {
          setRequestError(err.message || "Comparison request failed.");
          notify({
            title: "Comparison failed",
            description: err.message,
            tone: "danger",
          });
        }
      } finally {
        if (!cancelled && seq === requestSeqRef.current) setLoading(false);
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
  const structureChanges = result?.structure_changes || [];
  const trackedChanges = result?.tracked_changes || [];
  const assetChanges = result?.asset_changes || [];
  const formatCount =
    formatChanges.length + structureChanges.length + trackedChanges.length + assetChanges.length;

  const addedLines = result?.added_lines ?? result?.additions ?? 0;
  const removedLines = result?.removed_lines ?? result?.deletions ?? 0;
  const addedWords = result?.added_words ?? 0;
  const removedWords = result?.removed_words ?? 0;
  const changedParagraphs = result?.changed_paragraphs ?? 0;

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

  const changedHunkIndices = useMemo(
    () => hunks.map((h, i) => (h.op !== "equal" ? i : -1)).filter((i) => i >= 0),
    [hunks]
  );

  // Strictly refuse to claim "Identical" unless all applicable engines completed with zero diffs
  const hasEngineIssues =
    result &&
    (result.text_status !== "completed" ||
      result.visual_status === "failed" ||
      result.visual_status === "partial" ||
      result.formatting_status === "failed" ||
      result.formatting_status === "partial" ||
      (result.errors || []).length > 0);

  const allCompletedZero =
    result &&
    !hasEngineIssues &&
    addedLines === 0 &&
    removedLines === 0 &&
    formatCount === 0 &&
    !pageCountChanged &&
    (result.visual_status !== "completed" || (visualSummary && visualSummary.changedPages === 0));

  function jumpNextTextChange() {
    if (changedHunkIndices.length === 0) return;
    const nextIdx =
      changedHunkIndices.find((idx) => idx > activeHunkIdx) ?? changedHunkIndices[0];
    setActiveHunkIdx(nextIdx);
    const el = textScrollRef.current?.querySelector(`[data-hunk-idx="${nextIdx}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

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
              aria-label="Swap versions"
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
                    {result.visual_status === "failed" ? (
                      <Tag color="error" style={{ margin: 0, fontSize: 10.5, lineHeight: "16px", padding: "0 5px" }}>
                        failed
                      </Tag>
                    ) : visualSummary?.changedPages > 0 ? (
                      <Tag color="orange" style={{ margin: 0, fontSize: 10.5, lineHeight: "16px", padding: "0 5px" }}>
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
                      color={
                        result.formatting_status === "failed"
                          ? "error"
                          : formatCount > 0
                            ? "orange"
                            : "default"
                      }
                      style={{ margin: 0, fontSize: 10.5, lineHeight: "16px", padding: "0 5px" }}
                    >
                      {result.formatting_status === "failed"
                        ? "failed"
                        : result.formatting_status === "unavailable"
                          ? "n/a"
                          : formatCount}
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
                      color={
                        result.text_status === "failed"
                          ? "error"
                          : addedLines + removedLines > 0
                            ? "blue"
                            : "default"
                      }
                      style={{ margin: 0, fontSize: 10.5, lineHeight: "16px", padding: "0 5px" }}
                    >
                      {result.text_status === "failed" ? "failed" : addedLines + removedLines}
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
            Comparing text, DOCX formatting, structure, and rendered pages…
          </div>
        </div>
      ) : null}

      {/* Request-level failure */}
      {!loading && requestError ? (
        <Alert
          type="error"
          showIcon
          title="Could not compare versions"
          description={requestError}
          action={
            <Button size="small" icon={<RefreshCw size={13} />} onClick={() => runDiff(fromVer, toVer)}>
              Retry
            </Button>
          }
        />
      ) : null}

      {/* Results */}
      {!loading && !requestError && result ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {/* Explicit Errors / Partial Status Banner */}
          {(result.errors || []).length > 0 ? (
            <Alert
              type={result.overall_status === "failed" ? "error" : "warning"}
              showIcon
              icon={<AlertTriangle size={16} />}
              title={
                result.overall_status === "failed"
                  ? "Comparison could not complete"
                  : "Partial comparison result — one or more engines reported an issue"
              }
              description={
                <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 12.5 }}>
                  {result.errors.map((err, i) => (
                    <li key={i}>
                      <strong style={{ textTransform: "capitalize" }}>{err.engine}:</strong>{" "}
                      {err.message}
                    </li>
                  ))}
                </ul>
              }
              action={
                result.errors.some((e) => e.recoverable) ? (
                  <Button size="small" icon={<RefreshCw size={13} />} onClick={() => runDiff(fromVer, toVer)}>
                    Retry
                  </Button>
                ) : null
              }
            />
          ) : null}

          {(result.warnings || []).length > 0 ? (
            <div style={{ fontSize: 12, color: "var(--cl-warning-text)", background: "var(--cl-warning-bg)", border: "1px solid var(--cl-warning-border)", borderRadius: 6, padding: "6px 12px" }}>
              {result.warnings.map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          ) : null}

          {/* Summary Strip with accurate line / word / paragraph / engine semantics */}
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <StatusBadge tone={addedLines > 0 ? "success" : "neutral"}>
                +{addedLines} {addedLines === 1 ? "line" : "lines"}
              </StatusBadge>
              <StatusBadge tone={removedLines > 0 ? "danger" : "neutral"}>
                −{removedLines} {removedLines === 1 ? "line" : "lines"}
              </StatusBadge>
              <StatusBadge tone={addedWords > 0 || removedWords > 0 ? "info" : "neutral"}>
                +{addedWords} / −{removedWords} words
              </StatusBadge>
              {changedParagraphs > 0 ? (
                <StatusBadge tone="neutral">
                  {changedParagraphs} changed {changedParagraphs === 1 ? "para" : "paras"}
                </StatusBadge>
              ) : null}
              <StatusBadge tone={formatCount > 0 ? "warning" : "neutral"}>
                {formatCount} style/structure {formatCount === 1 ? "change" : "changes"}
              </StatusBadge>
              {pageCountChanged ? (
                <StatusBadge tone="info">
                  Pages: {result.from_page_count} → {result.to_page_count}
                </StatusBadge>
              ) : null}
              {visualSummary ? (
                <>
                  <StatusBadge tone={visualSummary.changedPages > 0 ? "warning" : "success"}>
                    {visualSummary.changedPages}/{visualSummary.totalPages} pages with direct changes
                  </StatusBadge>
                  {visualSummary.layoutShifted > 0 ? (
                    <StatusBadge tone="neutral">
                      {visualSummary.layoutShifted} unchanged {visualSummary.layoutShifted === 1 ? "line" : "lines"} shifted
                    </StatusBadge>
                  ) : null}
                </>
              ) : null}
              {allCompletedZero ? (
                <StatusBadge tone="success">No differences detected</StatusBadge>
              ) : null}
            </div>

            <Space size={4} wrap>
              <Tag color={statusTone(result.text_status)} style={{ margin: 0, fontSize: 11 }}>
                {statusLabel("Text", result.text_status)}
              </Tag>
              <Tag color={statusTone(result.formatting_status)} style={{ margin: 0, fontSize: 11 }}>
                {statusLabel("Format", result.formatting_status)}
              </Tag>
              <Tag color={statusTone(result.visual_status)} style={{ margin: 0, fontSize: 11 }}>
                {statusLabel("Visual", result.visual_status)}
              </Tag>
            </Space>
          </div>

          {/* Tab 1: Visual Compare */}
          {activeTab === "visual" ? (
            <VisualPdfDiff
              fromPdfUrl={result.from_pdf_url}
              toPdfUrl={result.to_pdf_url}
              fromLabel={`v${result.from_version}`}
              toLabel={`v${result.to_version}`}
              formatChanges={formatChanges}
              onSummaryChange={handleSummaryChange}
              onRetry={() => runDiff(fromVer, toVer)}
            />
          ) : null}

          {/* Tab 2: Formatting, Structure, Tracked Changes & Media */}
          {activeTab === "formatting" ? (
            <div style={{ maxHeight: "64vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
              {result.formatting_status === "failed" ? (
                <Alert
                  type="error"
                  showIcon
                  title="Formatting comparison failed"
                  description="We could not safely parse one or both DOCX files for formatting differences. No changes are shown because the comparison did not succeed."
                />
              ) : result.formatting_status === "unavailable" ? (
                <Alert
                  type="info"
                  showIcon
                  title="Formatting comparison unavailable"
                  description="OOXML style and structure comparison requires both versions to be uploaded DOCX files. Use Visual Compare or Text Diff for this version pair."
                />
              ) : (
                <>
                  {structureChanges.length > 0 ? (
                    <div className="cl-panel">
                      <div className="cl-panel-header">
                        <span className="cl-panel-title" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <LayoutTemplate size={14} /> Document Structure & Page Layout ({structureChanges.length})
                        </span>
                      </div>
                      <div className="cl-panel-body" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        {structureChanges.map((item, idx) => (
                          <div key={idx} style={{ fontSize: 13, color: "var(--cl-text)" }}>
                            • {item}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {trackedChanges.length > 0 ? (
                    <div className="cl-panel">
                      <div className="cl-panel-header">
                        <span className="cl-panel-title" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <FileEdit size={14} /> Embedded Tracked Changes ({trackedChanges.length})
                        </span>
                      </div>
                      <div className="cl-panel-body" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        {trackedChanges.map((item, idx) => (
                          <div key={idx} style={{ fontSize: 13, color: "var(--cl-text)" }}>
                            • {item}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {assetChanges.length > 0 ? (
                    <div className="cl-panel">
                      <div className="cl-panel-header">
                        <span className="cl-panel-title" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <ImageIcon size={14} /> Embedded Images & Media ({assetChanges.length})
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

                  {formatCount === 0 ? (
                    <div className="cl-panel" style={{ padding: 40 }}>
                      <Empty description="No effective font, color, size, alignment, spacing, list, table, header/footer, layout, or media changes detected." />
                    </div>
                  ) : formatChanges.length > 0 ? (
                    <div className="cl-panel">
                      <div className="cl-panel-header">
                        <span className="cl-panel-title">
                          Style & Formatting Changes ({formatChanges.length})
                        </span>
                        <span style={{ fontSize: 11.5, color: "var(--cl-text-muted)" }}>
                          Effective OOXML styles (exact PDF page numbers are not stored inside DOCX XML)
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
                              <span className="font-mono-meta" style={{ fontSize: 11.5, color: "var(--cl-text-muted)" }}>
                                {f.scope}
                              </span>
                              <Tag style={{ margin: 0, fontSize: 11 }}>
                                {f.kind === "paragraph"
                                  ? "Paragraph style"
                                  : f.kind === "table"
                                    ? "Table property"
                                    : "Text formatting"}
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
                  ) : null}
                </>
              )}
            </div>
          ) : null}

          {/* Tab 3: Word-level Text Diff */}
          {activeTab === "text" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  fontSize: 12,
                  color: "var(--cl-text-muted)",
                }}
              >
                <span>
                  Inline word-level diff · +{addedLines}/−{removedLines} lines · +{addedWords}/−{removedWords} words
                </span>
                <Space size={10}>
                  {changedHunkIndices.length > 0 ? (
                    <Button size="small" icon={<SkipForward size={13} />} onClick={jumpNextTextChange}>
                      Next change
                    </Button>
                  ) : null}
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                    <Switch size="small" checked={changesOnly} onChange={setChangesOnly} />
                    Changes only
                  </label>
                </Space>
              </div>

              {result.text_status === "failed" ? (
                <Alert
                  type="error"
                  showIcon
                  title="Text comparison failed"
                  description="We could not compute the text diff for these versions."
                />
              ) : (
                <div
                  ref={textScrollRef}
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
                            View {formatCount} style/structure {formatCount === 1 ? "change" : "changes"} →
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    hunks.map((h, i) => {
                      const isActive = i === activeHunkIdx && h.op !== "equal";
                      if (h.op === "equal") {
                        return (h.from_lines || []).map((ln, idx) => (
                          <div key={`eq-${i}-${idx}`} style={{ padding: "1px 14px", color: "var(--cl-text-muted)" }}>
                            {"  "}
                            {ln}
                          </div>
                        ));
                      }

                      return (
                        <div
                          key={`h-${i}`}
                          data-hunk-idx={i}
                          style={{
                            borderLeft: isActive ? "3px solid var(--cl-primary)" : "3px solid transparent",
                          }}
                        >
                          {h.from_start_line ? (
                            <div
                              style={{
                                fontSize: 10.5,
                                padding: "2px 14px",
                                color: "var(--cl-text-muted)",
                                background: "var(--cl-surface)",
                                borderTop: i > 0 ? "1px solid var(--cl-border-subtle)" : "none",
                                borderBottom: "1px solid var(--cl-border-subtle)",
                              }}
                            >
                              @@ v{result.from_version} L{h.from_start_line} → v{result.to_version} L{h.to_start_line} @@
                            </div>
                          ) : null}

                          {h.op === "replace" && (h.word_diffs || []).length > 0 ? (
                            <>
                              {Array.from({
                                length: Math.min(
                                  (h.from_lines || []).length,
                                  (h.to_lines || []).length,
                                  h.word_diffs.length
                                ),
                              }).map((_, k) => (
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
                              {(h.from_lines || [])
                                .slice(Math.min((h.from_lines || []).length, (h.to_lines || []).length, h.word_diffs.length))
                                .map((ln, idx) => (
                                  <div key={`rf-${i}-${idx}`} style={{ background: "rgba(185, 28, 28, 0.12)", color: "var(--cl-danger-text)", padding: "2px 14px" }}>
                                    − {ln}
                                  </div>
                                ))}
                              {(h.to_lines || [])
                                .slice(Math.min((h.from_lines || []).length, (h.to_lines || []).length, h.word_diffs.length))
                                .map((ln, idx) => (
                                  <div key={`rt-${i}-${idx}`} style={{ background: "rgba(4, 120, 87, 0.12)", color: "var(--cl-success-text)", padding: "2px 14px" }}>
                                    + {ln}
                                  </div>
                                ))}
                            </>
                          ) : (
                            <>
                              {(h.op === "delete" || h.op === "replace")
                                ? (h.from_lines || []).map((ln, idx) => (
                                    <div key={`f-${i}-${idx}`} style={{ background: "rgba(185, 28, 28, 0.12)", color: "var(--cl-danger-text)", padding: "2px 14px", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                                      − {ln}
                                    </div>
                                  ))
                                : null}
                              {(h.op === "insert" || h.op === "replace")
                                ? (h.to_lines || []).map((ln, idx) => (
                                    <div key={`t-${i}-${idx}`} style={{ background: "rgba(4, 120, 87, 0.12)", color: "var(--cl-success-text)", padding: "2px 14px", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                                      + {ln}
                                    </div>
                                  ))
                                : null}
                            </>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
