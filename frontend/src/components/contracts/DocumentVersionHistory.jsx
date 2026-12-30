"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Input, Modal, Select, Space } from "antd";
import {
  Copy,
  Download,
  ExternalLink,
  Eye,
  GitCompareArrows,
  Lock,
  LockOpen,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function sourceLabel(source) {
  if (source === "webdav") return "Desktop edit";
  if (source === "template_gen") return "Template draft";
  if (source === "restore") return "Restored";
  if (source === "final_build") return "Combined PDF";
  if (source === "signed_final") return "Executed";
  return source || "Upload";
}

export function DocumentVersionHistory({
  documentId,
  documentTitle,
  currentVersionNumber,
  canEdit = true,
  allowDesktopEdit = true,
  headerExtra = null,
  footer = null,
  onPreviewVersion,
  onChanged,
}) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { activeOrganizationId } = useAuth();

  const [sessionDialog, setSessionDialog] = useState(null);
  const [openingDesktop, setOpeningDesktop] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareFrom, setCompareFrom] = useState(1);
  const [compareTo, setCompareTo] = useState(2);
  const [compareResult, setCompareResult] = useState(null);
  const [comparing, setComparing] = useState(false);
  const [summarizingId, setSummarizingId] = useState(null);
  const [watchingWebDav, setWatchingWebDav] = useState(false);
  const lastVersionRef = useRef(currentVersionNumber || 0);
  const hadLockRef = useRef(false);

  const lockQuery = useQuery({
    queryKey: ["doc-lock", activeOrganizationId, documentId],
    queryFn: () => apiRequest(`/documents/${documentId}/lock`),
    enabled: Boolean(documentId),
    refetchInterval: (q) => {
      const hasLock = Boolean(q.state.data?.active_lock);
      return watchingWebDav || hasLock ? 3000 : false;
    },
    refetchOnWindowFocus: true,
  });

  const activeLock = lockQuery.data?.active_lock || null;
  const shouldPollVersions = Boolean(activeLock) || watchingWebDav;

  const versionsQuery = useQuery({
    queryKey: ["doc-versions", activeOrganizationId, documentId],
    queryFn: () => apiRequest(`/documents/${documentId}/versions`),
    enabled: Boolean(documentId),
    refetchInterval: shouldPollVersions ? 3000 : false,
    refetchOnWindowFocus: true,
  });

  const versions = versionsQuery.data || [];

  // Immediately refresh when user switches back from Word / LibreOffice
  useEffect(() => {
    if (!documentId) return undefined;
    const refreshNow = () => {
      queryClient.invalidateQueries({
        queryKey: ["doc-versions", activeOrganizationId, documentId],
      });
      queryClient.invalidateQueries({
        queryKey: ["doc-lock", activeOrganizationId, documentId],
      });
    };
    const onFocus = () => refreshNow();
    const onVisibility = () => {
      if (document.visibilityState === "visible") refreshNow();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [documentId, activeOrganizationId, queryClient]);

  // Detect new version saved via WebDAV / desktop editor and notify parent
  useEffect(() => {
    const latestNum = (versionsQuery.data || []).reduce(
      (max, v) => Math.max(max, Number(v.version_number || 0)),
      0
    );
    if (latestNum > lastVersionRef.current) {
      const hadPrevious = lastVersionRef.current > 0;
      lastVersionRef.current = latestNum;
      if (hadPrevious) {
        if (onChanged) onChanged();
        notify({ title: `Updated to v${latestNum}`, tone: "success" });
        const id = window.setTimeout(() => setWatchingWebDav(false), 0);
        return () => window.clearTimeout(id);
      }
    }
    return undefined;
  }, [versionsQuery.data, onChanged, notify]);

  // When an active WebDAV lock clears (Word/Writer closed), refresh versions once more
  useEffect(() => {
    if (activeLock) {
      hadLockRef.current = true;
    } else if (hadLockRef.current) {
      hadLockRef.current = false;
      queryClient.invalidateQueries({
        queryKey: ["doc-versions", activeOrganizationId, documentId],
      });
      if (onChanged) onChanged();
      const id = window.setTimeout(() => setWatchingWebDav(false), 0);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [activeLock, activeOrganizationId, documentId, queryClient, onChanged]);

  async function handleOpenDesktop() {
    setOpeningDesktop(true);
    try {
      const session = await apiRequest(`/documents/${documentId}/webdav-session`, {
        method: "POST",
      });
      setSessionDialog(session);
      setWatchingWebDav(true);
      queryClient.invalidateQueries({ queryKey: ["doc-lock", activeOrganizationId, documentId] });
      if (!session.locked_by_other && session.office_uri?.startsWith("ms-")) {
        window.location.href = session.office_uri;
      }
    } catch (err) {
      notify({
        title: "Could not open desktop session",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setOpeningDesktop(false);
    }
  }

  async function handleReleaseLock() {
    try {
      await apiRequest(`/documents/${documentId}/lock`, { method: "DELETE" });
      queryClient.invalidateQueries({ queryKey: ["doc-lock", activeOrganizationId, documentId] });
      notify({ title: "Editing lock released", tone: "success" });
    } catch (err) {
      notify({ title: "Could not release lock", description: err.message, tone: "danger" });
    }
  }

  async function handleDownload(ver) {
    try {
      const res = await apiRequest(`/documents/${documentId}/versions/${ver.id}/download-url`);
      window.open(res.download_url, "_blank", "noopener,noreferrer");
    } catch (err) {
      notify({ title: "Download failed", description: err.message, tone: "danger" });
    }
  }

  async function handleRestore(ver) {
    try {
      await apiRequest(`/documents/${documentId}/versions/${ver.id}/restore`, {
        method: "POST",
      });
      queryClient.invalidateQueries({ queryKey: ["doc-versions", activeOrganizationId, documentId] });
      if (onChanged) onChanged();
      notify({ title: `Restored v${ver.version_number} as a new version`, tone: "success" });
    } catch (err) {
      notify({ title: "Restore failed", description: err.message, tone: "danger" });
    }
  }

  async function handleSummarize(ver) {
    setSummarizingId(ver.id);
    try {
      await apiRequest(`/documents/${documentId}/versions/${ver.id}/summary?force=true`, {
        method: "POST",
      });
      queryClient.invalidateQueries({ queryKey: ["doc-versions", activeOrganizationId, documentId] });
      notify({ title: `Summary generated for v${ver.version_number}`, tone: "success" });
    } catch (err) {
      notify({
        title: "Could not summarize version",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setSummarizingId(null);
    }
  }

  return (
    <Card
      title={
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span>{documentTitle}</span>
          <StatusBadge tone="neutral">v{currentVersionNumber}</StatusBadge>
          {shouldPollVersions ? (
            <span style={{ fontSize: 11.5, fontWeight: 400, color: "var(--cl-text-muted)" }}>
              Watching for desktop save…
            </span>
          ) : null}
        </div>
      }
      extra={
        <Space wrap size={8}>
          {versions.length >= 2 ? (
            <Button
              size="small"
              icon={<GitCompareArrows size={13} />}
              onClick={() => {
                const nums = versions.map((x) => x.version_number).sort((a, b) => a - b);
                setCompareFrom(nums[nums.length - 2] || nums[0]);
                setCompareTo(nums[nums.length - 1]);
                setCompareResult(null);
                setCompareOpen(true);
              }}
            >
              Compare Versions
            </Button>
          ) : null}
          {headerExtra}
          {canEdit && allowDesktopEdit ? (
            <Button
              type="primary"
              size="small"
              icon={<ExternalLink size={13} />}
              loading={openingDesktop}
              onClick={handleOpenDesktop}
            >
              Edit in Desktop
            </Button>
          ) : null}
        </Space>
      }
      styles={{ body: { padding: 0 } }}
    >
      {activeLock ? (
        <div style={{ padding: "10px 16px", borderBottom: "1px solid var(--cl-border)" }}>
          <Alert
            type="warning"
            showIcon
            icon={<Lock size={14} />}
            title={
              <span>
                Locked by <strong>{activeLock.owner_display_name}</strong> until{" "}
                {new Date(activeLock.expires_at).toLocaleTimeString()}
              </span>
            }
            action={
              canEdit ? (
                <Button
                  size="small"
                  icon={<LockOpen size={13} />}
                  onClick={handleReleaseLock}
                >
                  Release Lock
                </Button>
              ) : null
            }
          />
        </div>
      ) : null}

      {versions.length === 0 ? (
        <div
          style={{
            padding: "28px 16px",
            textAlign: "center",
            fontSize: 13,
            color: "var(--cl-text-muted)",
          }}
        >
          No versions saved yet.
        </div>
      ) : (
        versions.map((v, idx) => {
          const isCurrent = v.version_number === currentVersionNumber;
          return (
            <div
              key={v.id}
              style={{
                padding: "14px 16px",
                borderBottom:
                  idx < versions.length - 1 || footer
                    ? "1px solid var(--cl-border)"
                    : "none",
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <div style={{ fontSize: 13 }}>
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                    <span className="font-mono-meta" style={{ fontWeight: 600 }}>
                      v{v.version_number}
                    </span>
                    <StatusBadge tone={isCurrent ? "success" : "neutral"}>
                      {isCurrent ? "Latest" : sourceLabel(v.source_type)}
                    </StatusBadge>
                    <span style={{ color: "var(--cl-text)", fontWeight: 500 }}>
                      {v.original_filename}
                    </span>
                    <span className="font-mono-meta" style={{ color: "var(--cl-text-muted)" }}>
                      {formatBytes(v.file_size_bytes)}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--cl-text-muted)", marginTop: 4 }}>
                    {v.version_description || sourceLabel(v.source_type)} ·{" "}
                    {new Date(v.created_at).toLocaleString()}
                  </div>
                </div>
                <Space wrap size={6}>
                  <Button
                    size="small"
                    icon={<Sparkles size={13} />}
                    loading={summarizingId === v.id}
                    onClick={() => handleSummarize(v)}
                  >
                    {v.ai_summary ? "Regenerate" : "Summarize"}
                  </Button>
                  {onPreviewVersion ? (
                    <Button
                      size="small"
                      icon={<Eye size={13} />}
                      onClick={() => onPreviewVersion(v)}
                    >
                      Preview
                    </Button>
                  ) : null}
                  <Button
                    size="small"
                    icon={<Download size={13} />}
                    onClick={() => handleDownload(v)}
                  >
                    Download
                  </Button>
                  {canEdit && !isCurrent ? (
                    <Button
                      size="small"
                      icon={<RotateCcw size={13} />}
                      onClick={() => handleRestore(v)}
                    >
                      Restore
                    </Button>
                  ) : null}
                </Space>
              </div>

              {v.ai_summary ? (
                <div className="cl-ai-summary">
                  <span className="cl-ai-summary-label">
                    AI Summary (v{v.version_number})
                  </span>
                  {v.ai_summary}
                </div>
              ) : null}
            </div>
          );
        })
      )}

      {footer ? <div style={{ padding: "12px 16px" }}>{footer}</div> : null}

      <Modal
        open={Boolean(sessionDialog)}
        onCancel={() => setSessionDialog(null)}
        title="Desktop editing link ready"
        closeIcon={<X size={16} />}
        footer={[
          sessionDialog?.office_uri?.startsWith("ms-") && !sessionDialog.locked_by_other ? (
            <Button
              key="word"
              type="primary"
              href={sessionDialog.office_uri}
            >
              Launch Word
            </Button>
          ) : null,
          <Button key="close" onClick={() => setSessionDialog(null)}>
            Close
          </Button>,
        ].filter(Boolean)}
      >
        <p style={{ fontSize: 13, color: "var(--cl-text-muted)" }}>
          {sessionDialog?.locked_by_other
            ? `Currently locked by ${sessionDialog.active_lock?.owner_display_name}.`
            : "Save your edits in Word or LibreOffice to automatically create a new immutable version."}
        </p>
        {sessionDialog ? (
          <Space.Compact style={{ width: "100%" }}>
            <Input
              readOnly
              value={sessionDialog.webdav_url}
              className="font-mono-meta"
            />
            <Button
              icon={<Copy size={13} />}
              onClick={async () => {
                await navigator.clipboard.writeText(sessionDialog.webdav_url);
                notify({ title: "WebDAV link copied", tone: "success" });
              }}
            />
          </Space.Compact>
        ) : null}
      </Modal>

      <Modal
        open={compareOpen}
        onCancel={() => setCompareOpen(false)}
        title="Compare document versions"
        width={760}
        closeIcon={<X size={16} />}
        footer={[
          <Button key="close" onClick={() => setCompareOpen(false)}>
            Close
          </Button>,
        ]}
      >
        <Space wrap style={{ marginBottom: 14 }}>
          <Select
            style={{ width: 100 }}
            value={compareFrom}
            onChange={(val) => setCompareFrom(Number(val))}
            options={versions.map((ver) => ({
              value: ver.version_number,
              label: `v${ver.version_number}`,
            }))}
          />
          <span style={{ fontSize: 13, color: "var(--cl-text-muted)" }}>to</span>
          <Select
            style={{ width: 100 }}
            value={compareTo}
            onChange={(val) => setCompareTo(Number(val))}
            options={versions.map((ver) => ({
              value: ver.version_number,
              label: `v${ver.version_number}`,
            }))}
          />
          <Button
            type="primary"
            loading={comparing}
            onClick={async () => {
              setComparing(true);
              try {
                const res = await apiRequest(
                  `/documents/${documentId}/compare?from_version=${compareFrom}&to_version=${compareTo}`
                );
                setCompareResult(res);
              } catch (err) {
                notify({
                  title: "Comparison failed",
                  description: err.message,
                  tone: "danger",
                });
              } finally {
                setComparing(false);
              }
            }}
          >
            Run Diff
          </Button>
        </Space>

        {compareResult ? (
          <div>
            <Space style={{ marginBottom: 8 }}>
              <StatusBadge tone="success">+{compareResult.additions} added</StatusBadge>
              <StatusBadge tone="danger">−{compareResult.deletions} removed</StatusBadge>
            </Space>
            <div
              className="font-mono-meta"
              style={{
                border: "1px solid var(--cl-border)",
                borderRadius: 6,
                background: "var(--cl-surface-subtle)",
                padding: 8,
                maxHeight: 360,
                overflowY: "auto",
              }}
            >
              {(compareResult.hunks || []).length === 0 ? (
                <div style={{ textAlign: "center", padding: 24, color: "var(--cl-text-muted)" }}>
                  No differences detected.
                </div>
              ) : (
                (compareResult.hunks || []).map((h, i) => (
                  <div key={i}>
                    {h.op === "delete" || h.op === "replace"
                      ? (h.from_lines || []).map((ln, idx) => (
                          <div
                            key={`f-${idx}`}
                            style={{
                              background: "rgba(185, 28, 28, 0.12)",
                              color: "#b91c1c",
                              padding: "1px 8px",
                            }}
                          >
                            − {ln}
                          </div>
                        ))
                      : null}
                    {h.op === "insert" || h.op === "replace"
                      ? (h.to_lines || []).map((ln, idx) => (
                          <div
                            key={`t-${idx}`}
                            style={{
                              background: "rgba(4, 120, 87, 0.12)",
                              color: "#047857",
                              padding: "1px 8px",
                            }}
                          >
                            + {ln}
                          </div>
                        ))
                      : null}
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </Card>
  );
}
