"use client";

import { use, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Breadcrumb,
  Button,
  Card,
  Drawer,
  Dropdown,
  Input,
  Modal,
  Pagination,
  Segmented,
  Select,
  Space,
  Spin,
  Upload,
} from "antd";
import {
  Check,
  ChevronDown,
  Download,
  Eye,
  FilePlus2,
  OctagonX,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  PenLine,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Upload as UploadIcon,
  X,
} from "lucide-react";
import { ContractAiAssistant } from "@/components/contracts/ContractAiAssistant";
import { ContractDiscussion } from "@/components/contracts/ContractDiscussion";
import { ContractNotes } from "@/components/contracts/ContractNotes";
import { ContractObligations } from "@/components/contracts/ContractObligations";
import { ContractOverviewPanel } from "@/components/contracts/ContractOverviewPanel";
import { ContractRedlineReview } from "@/components/contracts/ContractRedlineAndLinks";
import { ContractRiskAndClauses } from "@/components/contracts/ContractRiskAndClauses";
import { DocumentVersionHistory } from "@/components/contracts/DocumentVersionHistory";
import { EditContractModal } from "@/components/contracts/EditContractModal";
import { DocumentFileViewer } from "@/components/documents/DocumentFileViewer";
import { FileDropzone } from "@/components/documents/FileDropzone";
import { FormField } from "@/components/form-field";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { formatActivityDetail, formatActivityLabel } from "@/lib/activityLabels";
import { formatCurrency } from "@/lib/currency";
import { apiRequest, getAccessToken } from "@/services/apiClient";

export default function ContractDetailPage({ params }) {
  const { id } = use(params);
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { user, isOwner, isAuthenticated, activeOrganizationId, hasPermission } = useAuth();
  const isDrafter = isOwner || hasPermission("contracts:contract:write");

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [viewMode, setViewMode] = useState("overview"); // "overview" | "workspace" | "collaboration" | "logs"
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [logFilter, setLogFilter] = useState("all"); // "all" | "approvals" | "versions" | "signing"
  const [logPage, setLogPage] = useState(1);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);

  const [stopOpen, setStopOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [stopReason, setStopReason] = useState("");
  const [stopping, setStopping] = useState(false);

  const [replaceStampFile, setReplaceStampFile] = useState(null);
  const [uploadingStamp, setUploadingStamp] = useState(false);
  const [buildingFinal, setBuildingFinal] = useState(false);

  const [decisionTarget, setDecisionTarget] = useState(null);
  const [decisionRemarks, setDecisionRemarks] = useState("");
  const [deciding, setDeciding] = useState(false);

  const [renotifyingId, setRenotifyingId] = useState(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const contractQuery = useQuery({
    queryKey: ["contract", activeOrganizationId, id],
    queryFn: () => apiRequest(`/contracts/${id}`),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
    refetchOnWindowFocus: true,
  });

  const docsQuery = useQuery({
    queryKey: ["contract-documents", activeOrganizationId, id],
    queryFn: () => apiRequest(`/documents?contract_id=${id}`),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
    refetchOnWindowFocus: true,
  });

  const approvalsQuery = useQuery({
    queryKey: ["contract-approvals", activeOrganizationId, id],
    queryFn: () => apiRequest(`/contracts/${id}/approvals`),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const timelineQuery = useQuery({
    queryKey: ["contract-timeline", activeOrganizationId, id],
    queryFn: () => apiRequest(`/contracts/${id}/timeline`),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
    refetchOnWindowFocus: true,
  });

  const sigRequestsQuery = useQuery({
    queryKey: ["contract-execution-summary", activeOrganizationId, id],
    queryFn: () => apiRequest(`/contracts/${id}/execution-summary`),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
    refetchOnWindowFocus: true,
  });

  const mySigAssignmentsQuery = useQuery({
    queryKey: ["signatures-my-assignments", activeOrganizationId, user?.id],
    queryFn: () => apiRequest("/signatures/my-assignments"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
    refetchOnWindowFocus: true,
  });

  const contract = contractQuery.data;
  const allDocs = docsQuery.data?.items || [];
  const finalPdfDocs = allDocs.filter((d) => d.document_type === "executed_contract");
  const editableDocs = allDocs.filter(
    (d) =>
      d.document_type !== "supporting_document" &&
      d.document_type !== "stamp_paper" &&
      d.document_type !== "executed_contract" &&
      d.document_type !== "signed_copy"
  );
  const stampDocs = allDocs.filter((d) => d.document_type === "stamp_paper");
  const supportingDocs = allDocs.filter((d) => d.document_type === "supporting_document");

  const approvals = useMemo(() => approvalsQuery.data || [], [approvalsQuery.data]);
  const sigRequests = useMemo(() => sigRequestsQuery.data || [], [sigRequestsQuery.data]);
  const hasPendingRound = approvals.some((r) => r.status === "pending");
  const hasMyPendingTurn = approvals.some((r) =>
    (r.decisions || []).some(
      (d) => user?.id && d.approver_user_id === user.id && d.is_current_turn
    )
  );
  const myActiveSig = (mySigAssignmentsQuery.data || []).find(
    (s) => s.contract_id === id && s.is_my_turn
  );
  const hasActiveOrCompletedExecution = sigRequests.some((r) =>
    ["sent", "partially_signed", "pending", "in_progress", "completed"].includes(r.status)
  );

  // Strictly separate role capabilities:
  // - Drafter: full edits when not locked by pending round, stop, or execution
  // - Active Reviewer/Approver: Approve/Return/Reject, optional Stop & Supporting Upload
  // - Internal Signatory (or completed participant): View + Sign ONLY (no Stop / Upload)
  const canStop =
    !contract?.stopped_at &&
    !hasActiveOrCompletedExecution &&
    (isDrafter || hasMyPendingTurn);
  const canUploadSupporting =
    !contract?.stopped_at &&
    !hasActiveOrCompletedExecution &&
    (isDrafter || hasMyPendingTurn);
  const isViewOnlyParticipant = !isDrafter && !hasMyPendingTurn && !myActiveSig;
  const canEditOfficial =
    hasPermission("contracts:contract:write") &&
    !hasPendingRound &&
    !contract?.stopped_at &&
    !hasActiveOrCompletedExecution;

  const currentStage = useMemo(() => {
    if (!contract) return { label: "Draft", tone: "neutral" };
    // Single source of truth: trust the live stage computed by backend
    // `compute_live_stages_map` so Dashboard, Contracts list, and Detail always match.
    if (contract.status_name) {
      return {
        label: contract.status_name,
        tone: contract.status_color_token || "neutral",
      };
    }
    return { label: "Draft", tone: "neutral" };
  }, [contract]);

  const stageLogRows = useMemo(() => {
    const rows = [];
    if (contract?.created_at) {
      rows.push({
        id: `draft-${contract.id}`,
        stage: "Draft",
        tone: "neutral",
        user: contract.owner_name || contract.created_by_name || "Drafter",
        status: "created",
        remarks: `Contract ${contract.contract_number} drafted`,
        timestamp: contract.created_at,
      });
    }
    for (const round of approvals) {
      const stageLabel = round.review_type === "review" ? "Review" : "Approve";
      const stageTone = round.review_type === "review" ? "info" : "warning";
      for (const d of round.decisions || []) {
        rows.push({
          id: `appr-${d.id}`,
          stage: stageLabel,
          tone: stageTone,
          user: d.approver_name || d.approver_email || "Assigned user",
          status: d.decision || round.status || "pending",
          remarks: d.comments || round.instructions || round.title || "—",
          timestamp: d.decided_at || d.created_at || round.created_at,
        });
      }
    }
    for (const req of sigRequests) {
      if (req.status === "cancelled") continue;
      const parts = req.participants || [];
      if (parts.length === 0) {
        rows.push({
          id: `sig-req-${req.id}`,
          stage: "Execution",
          tone: "info",
          user: req.provider_code || "E-Sign Provider",
          status: req.status || "sent",
          remarks: req.title || "Signature request initiated",
          timestamp: req.completed_at || req.created_at,
        });
      } else {
        for (const p of parts) {
          rows.push({
            id: `sig-part-${p.id}`,
            stage: "Execution",
            tone: p.status === "signed" ? "success" : "info",
            user: p.name || p.email || "Signatory",
            status: p.status || req.status || "sent",
            remarks:
              p.decline_reason ||
              (p.participant_type === "internal"
                ? "Internal Signatory"
                : "External Party Signatory"),
            timestamp: p.signed_at || req.created_at,
          });
        }
      }
    }
    if (contract?.stopped_at) {
      rows.push({
        id: `stop-${contract.id}`,
        stage: "Stop",
        tone: "danger",
        user: contract.stopped_by_name || "User",
        status: "stopped",
        remarks: contract.stop_reason || "Contract stopped",
        timestamp: contract.stopped_at,
      });
    }
    return rows.sort((a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0));
  }, [contract, approvals, sigRequests]);

  const filteredLogs = useMemo(() => {
    const items = timelineQuery.data || [];
    if (logFilter === "all") return items;
    if (logFilter === "approvals") {
      return items.filter((e) => String(e.action || "").startsWith("approval."));
    }
    if (logFilter === "versions") {
      return items.filter(
        (e) =>
          String(e.action || "").startsWith("document.version.") ||
          String(e.action || "").includes("final_agreement") ||
          String(e.action || "").includes("stamp_paper") ||
          String(e.action || "").includes("appendices")
      );
    }
    if (logFilter === "signing") {
      return items.filter((e) => String(e.action || "").startsWith("signature."));
    }
    return items;
  }, [timelineQuery.data, logFilter]);

  async function openPreview(doc, ver = null) {
    const version = ver || doc.current_version;
    if (!version) return;
    const lowerName = (version.original_filename || "").toLowerCase();
    const isOffice =
      /\.(docx|doc|odt|rtf)$/.test(lowerName) ||
      (version.mime_type || "").includes("wordprocessingml") ||
      (version.mime_type || "") === "application/msword";
    setPreviewDoc({
      ...doc,
      current_version: version,
      current_version_number: version.version_number,
    });
    setPreviewUrl(null);
    if (isOffice) {
      try {
        const res = await apiRequest(
          `/documents/${doc.id}/versions/${version.id}/preview-pdf-url`
        );
        setPreviewDoc({
          ...doc,
          current_version: {
            ...version,
            mime_type: "application/pdf",
            original_filename: res.filename || `${version.original_filename}.pdf`,
            page_count: res.page_count ?? version.page_count,
          },
          current_version_number: version.version_number,
        });
        setPreviewUrl(res.download_url);
        return;
      } catch {
        // Fall back to direct file preview only if canonical PDF endpoint fails
      }
    }
    try {
      const res = await apiRequest(`/documents/${doc.id}/versions/${version.id}/download-url`);
      setPreviewUrl(res.download_url);
    } catch {
      setPreviewUrl(null);
    }
  }

  async function downloadLatest(doc) {
    const verId = doc?.current_version_id;
    if (!verId) return;
    try {
      const res = await apiRequest(`/documents/${doc.id}/versions/${verId}/download-url`);
      window.open(res.download_url, "_blank", "noopener,noreferrer");
    } catch (err) {
      notify({ title: "Download failed", description: err.message, tone: "danger" });
    }
  }

  async function downloadAgreementPdf() {
    if (!contract) return;
    setDownloadingPdf(true);
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";
      const tok = getAccessToken();
      const res = await fetch(`${apiBase}/contracts/${id}/download-pdf`, {
        headers: {
          ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
          ...(activeOrganizationId ? { "X-Organization-Id": activeOrganizationId } : {}),
        },
      });
      if (!res.ok) {
        let msg = "Failed to generate PDF.";
        try {
          const j = await res.json();
          msg = j?.error?.message || j?.detail || msg;
        } catch {}
        throw new Error(msg);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safeName = (contract.title || contract.contract_number || "agreement")
        .replace(/[^A-Za-z0-9._-]+/g, "_")
        .replace(/^_+|_+$/g, "");
      a.download = `${safeName}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      queryClient.invalidateQueries({
        queryKey: ["contract-timeline", activeOrganizationId, id],
      });
    } catch (err) {
      notify({ title: "PDF download failed", description: err.message, tone: "danger" });
    } finally {
      setDownloadingPdf(false);
    }
  }

  function refreshContractWorkspace() {
    queryClient.invalidateQueries({ queryKey: ["contract", activeOrganizationId, id] });
    queryClient.invalidateQueries({
      queryKey: ["contract-documents", activeOrganizationId, id],
    });
    queryClient.invalidateQueries({
      queryKey: ["contract-timeline", activeOrganizationId, id],
    });
    queryClient.invalidateQueries({
      queryKey: ["contract-execution-summary", activeOrganizationId, id],
    });
  }

  async function uploadStampPaper(file) {
    setUploadingStamp(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";
      const tok = getAccessToken();
      const res = await fetch(`${apiBase}/contracts/${id}/stamp-paper/upload`, {
        method: "POST",
        headers: {
          ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
          ...(activeOrganizationId ? { "X-Organization-Id": activeOrganizationId } : {}),
        },
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Invalid stamp paper PDF.");
      queryClient.invalidateQueries({ queryKey: ["contract", activeOrganizationId, id] });
      queryClient.invalidateQueries({ queryKey: ["contract-documents", activeOrganizationId, id] });
      queryClient.invalidateQueries({ queryKey: ["contract-timeline", activeOrganizationId, id] });
      notify({
        title: json?.final_pdf_built
          ? `Stamp paper uploaded & merged as Page 1 (${json.final_pdf_page_count} pages)`
          : "Stamp paper uploaded — will be fixed as Page 1 automatically",
        tone: "success",
      });
    } catch (err) {
      notify({ title: "Stamp paper error", description: err.message, tone: "danger" });
    } finally {
      setUploadingStamp(false);
      setReplaceStampFile(null);
    }
  }

  async function handleBuildFinal() {
    setBuildingFinal(true);
    try {
      const res = await apiRequest(`/contracts/${id}/final-agreement/build`, {
        method: "POST",
      });
      queryClient.invalidateQueries({ queryKey: ["contract-documents", activeOrganizationId, id] });
      queryClient.invalidateQueries({ queryKey: ["contract-timeline", activeOrganizationId, id] });
      notify({
        title: `Combined PDF ready (${res.page_count} pages${
          res.has_stamp_paper ? ", stamp paper first" : ""
        })`,
        tone: "success",
      });
    } catch (err) {
      notify({ title: "Could not build PDF", description: err.message, tone: "danger" });
    } finally {
      setBuildingFinal(false);
    }
  }

  async function handleStop() {
    if (!stopReason.trim()) return;
    setStopping(true);
    try {
      await apiRequest(`/contracts/${id}/stop`, {
        method: "POST",
        body: JSON.stringify({ reason: stopReason.trim() }),
      });
      setStopOpen(false);
      setStopReason("");
      queryClient.invalidateQueries({ queryKey: ["contract", activeOrganizationId, id] });
      queryClient.invalidateQueries({ queryKey: ["contract-timeline", activeOrganizationId, id] });
      notify({ title: "Contract stopped (all records preserved)", tone: "success" });
    } catch (err) {
      notify({ title: "Failed to stop contract", description: err.message, tone: "danger" });
    } finally {
      setStopping(false);
    }
  }

  async function handleDecisionSubmit() {
    if (!decisionTarget) return;
    if (decisionTarget.decision !== "approved" && !decisionRemarks.trim()) {
      notify({ title: "Remarks are required", tone: "danger" });
      return;
    }
    setDeciding(true);
    try {
      await apiRequest(`/approvals/${decisionTarget.roundId}/decide`, {
        method: "POST",
        body: JSON.stringify({
          decision: decisionTarget.decision,
          comments: decisionRemarks.trim() || null,
        }),
      });
      setDecisionTarget(null);
      setDecisionRemarks("");
      queryClient.invalidateQueries({ queryKey: ["contract-approvals", activeOrganizationId, id] });
      queryClient.invalidateQueries({ queryKey: ["contract-timeline", activeOrganizationId, id] });
      notify({ title: "Decision recorded", tone: "success" });
    } catch (err) {
      notify({ title: "Decision failed", description: err.message, tone: "danger" });
    } finally {
      setDeciding(false);
    }
  }

  if (contractQuery.isLoading) {
    return (
      <div style={{ padding: 64, textAlign: "center" }}>
        <Spin />
      </div>
    );
  }

  if (!contract) {
    return (
      <Alert
        type="warning"
        showIcon
        title="Contract not found"
        action={<Link href="/contracts">Back to Contracts</Link>}
      />
    );
  }

  const counterparty = (contract.parties || []).find((p) => p.party_role !== "internal");
  const latestMain =
    editableDocs.find((d) => d.id === contract.primary_document_id) || editableDocs[0];
  const latestStamp = stampDocs[0] || null;

  return (
    <div>
      {/* Two-row Subframe-aligned Header */}
      <div
        style={{
          borderBottom: "1px solid var(--cl-border)",
          paddingBottom: 16,
          marginBottom: 20,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <Breadcrumb
            items={[
              { title: <Link href="/contracts">Contracts</Link> },
              {
                title: (
                  <span className="font-mono-meta">{contract.contract_number}</span>
                ),
              },
            ]}
          />
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {/* Desktop: 4 clean primary tabs + Intelligence dropdown */}
            <div className="cl-desktop-only" style={{ alignItems: "center", gap: 8 }}>
              <Segmented
                value={
                  ["overview", "workspace", "collaboration", "notes", "logs"].includes(viewMode)
                    ? viewMode
                    : ""
                }
                onChange={setViewMode}
                options={[
                  { label: "Overview", value: "overview" },
                  { label: "Document", value: "workspace" },
                  { label: "Collaboration", value: "collaboration" },
                  { label: "Notes", value: "notes" },
                  { label: "Activity", value: "logs" },
                ]}
              />
              <Dropdown
                trigger={["click"]}
                menu={{
                  onClick: ({ key }) => setViewMode(key),
                  items: [
                    { key: "obligations", label: "Obligations" },
                    { key: "risk", label: "Risk & Clauses" },
                    { key: "redline", label: "Redline Review" },
                  ],
                }}
              >
                <Button
                  type={
                    ["obligations", "risk", "redline"].includes(viewMode)
                      ? "primary"
                      : "default"
                  }
                  icon={<ChevronDown size={13} />}
                  iconPlacement="end"
                >
                  {viewMode === "obligations"
                    ? "Obligations"
                    : viewMode === "risk"
                      ? "Risk & Clauses"
                      : viewMode === "redline"
                        ? "Redline Review"
                        : "Workspaces"}
                </Button>
              </Dropdown>
            </div>
            {/* Mobile: clean section picker (no squished horizontal tabs) */}
            <Select
              className="cl-mobile-only"
              style={{ minWidth: 165 }}
              value={viewMode}
              onChange={setViewMode}
              options={[
                { value: "overview", label: "Overview" },
                { value: "workspace", label: "Document" },
                { value: "collaboration", label: "Collaboration" },
                { value: "notes", label: "Notes" },
                { value: "obligations", label: "Obligations" },
                { value: "risk", label: "Risk & Clauses" },
                { value: "redline", label: "Redline Review" },
                { value: "logs", label: "Activity" },
              ]}
            />
            <Button
              type="primary"
              icon={<Sparkles size={14} />}
              onClick={() => setAiDrawerOpen(true)}
            >
              AI Assistant
            </Button>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
            <Button
              size="small"
              aria-label="Toggle contract details"
              icon={
                sidebarOpen ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />
              }
              onClick={() => setSidebarOpen((v) => !v)}
            />
            <h1
              style={{
                margin: 0,
                fontSize: 22,
                fontWeight: 600,
                lineHeight: "28px",
                letterSpacing: "-0.025em",
                color: "var(--cl-text)",
              }}
            >
              {contract.title}
            </h1>
            <StatusPill status={currentStage.label} tone={currentStage.tone} />
          </div>

          <Space wrap size={8}>
            {hasPermission("contracts:contract:write") &&
            !contract.stopped_at &&
            !hasActiveOrCompletedExecution ? (
              <>
                <Button icon={<Pencil size={14} />} onClick={() => setEditOpen(true)}>
                  Edit
                </Button>
                <Link href={`/contracts/${id}/append`}>
                  <Button icon={<FilePlus2 size={14} />}>Append PDFs</Button>
                </Link>
                <Link href={`/contracts/${id}/signing-placement`}>
                  <Button icon={<PenLine size={14} />}>Signing</Button>
                </Link>
                <Link href={`/contracts/${id}/initiate`}>
                  <Button type="primary" icon={<Play size={14} />}>
                    Initiate
                  </Button>
                </Link>
              </>
            ) : null}
            {canStop ? (
              <Button
                danger
                icon={<OctagonX size={14} />}
                onClick={() => {
                  setStopReason("");
                  setStopOpen(true);
                }}
              >
                Stop
              </Button>
            ) : null}
          </Space>
        </div>
      </div>

      {contract.stopped_at ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          title={
            <span>
              <strong>Stopped</strong> on {new Date(contract.stopped_at).toLocaleString()}
              {contract.stop_reason ? ` — ${contract.stop_reason}` : ""}. All documents,
              versions, and audit logs remain preserved.
            </span>
          }
        />
      ) : null}

      {myActiveSig ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title="Your signature is required on this contract."
          action={
            <Button
              type="primary"
              size="small"
              icon={<PenLine size={13} />}
              onClick={async () => {
                try {
                  const res = await apiRequest(
                    `/signatures/requests/${myActiveSig.signature_request_id}/my-signing-link`,
                    { method: "POST" }
                  );
                  if (res?.signing_url) window.location.href = res.signing_url;
                } catch (err) {
                  notify({
                    title: "Could not open signing portal",
                    description: err.message,
                    tone: "danger",
                  });
                }
              }}
            >
              Sign Contract
            </Button>
          }
        />
      ) : null}

      {isViewOnlyParticipant && !contract.stopped_at ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title="View-only access — you have no pending action on this contract."
        />
      ) : null}

      <div className={`cl-contract-grid ${sidebarOpen ? "with-sidebar" : ""}`}>
        {sidebarOpen ? (
          <aside className="cl-panel">
            <div className="cl-panel-header" style={{ padding: "12px 16px" }}>
              <h2 className="cl-panel-title" style={{ fontSize: 12.5 }}>
                Contract details
              </h2>
            </div>
            <div>
              <div className="cl-kv-row">
                <span className="cl-kv-label">ID</span>
                <span className="cl-kv-value font-mono-meta">
                  {contract.contract_number}
                </span>
              </div>
              <div className="cl-kv-row">
                <span className="cl-kv-label">Type</span>
                <span className="cl-kv-value">{contract.category_name || "—"}</span>
              </div>
              <div className="cl-kv-row">
                <span className="cl-kv-label">Stage</span>
                <span className="cl-kv-value">{currentStage.label}</span>
              </div>
              <div className="cl-kv-row">
                <span className="cl-kv-label">External Party</span>
                <span className="cl-kv-value">
                  {counterparty?.counterparty_name || "—"}
                </span>
              </div>
              <div className="cl-kv-row">
                <span className="cl-kv-label">Signatories</span>
                <span className="cl-kv-value">
                  {(contract.contacts || []).length === 0
                    ? "—"
                    : contract.contacts.map((c) => c.full_name).join(", ")}
                </span>
              </div>
              <div className="cl-kv-row">
                <span className="cl-kv-label">Value</span>
                <span className="cl-kv-value font-mono-meta">
                  {contract.contract_value
                    ? formatCurrency(contract.contract_value, contract.currency || "INR")
                    : "—"}
                </span>
              </div>
              <div className="cl-kv-row">
                <span className="cl-kv-label">Expiry</span>
                <span className="cl-kv-value font-mono-meta">
                  {contract.expiry_date || "—"}
                </span>
              </div>
            </div>
            {latestMain || latestStamp ? (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  padding: 12,
                  borderTop: "1px solid var(--cl-border-subtle)",
                  background: "var(--cl-surface-subtle)",
                }}
              >
                {latestMain ? (
                  <Button
                    block
                    size="small"
                    loading={downloadingPdf}
                    icon={<Download size={13} />}
                    onClick={downloadAgreementPdf}
                  >
                    Download Agreement (PDF)
                  </Button>
                ) : null}
                {latestStamp ? (
                  <Button
                    block
                    size="small"
                    icon={<Download size={13} />}
                    onClick={() => downloadLatest(latestStamp)}
                  >
                    Download Stamp Paper
                  </Button>
                ) : null}
              </div>
            ) : null}
          </aside>
        ) : null}

        <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          {viewMode === "overview" ? (
            <ContractOverviewPanel
              contract={contract}
              canWrite={isDrafter}
              onNavigate={setViewMode}
              onOpenAi={() => setAiDrawerOpen(true)}
            />
          ) : viewMode === "parties" ? (
            (() => {
              const allContacts = contract.contacts || [];
              const internalContacts = allContacts.filter(
                (c) =>
                  c.party_role === "internal" ||
                  String(c.role_in_contract || "").toLowerCase().includes("internal")
              );
              const externalContacts = allContacts.filter(
                (c) => !internalContacts.includes(c)
              );
              const renderPersonTable = (items, emptyMsg) =>
                items.length === 0 ? (
                  <div
                    className="cl-panel-body"
                    style={{ fontSize: 12.5, color: "var(--cl-text-muted)" }}
                  >
                    {emptyMsg}
                  </div>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <div
                      style={{
                        minWidth: 560,
                        display: "grid",
                        gridTemplateColumns: "1.1fr 1.2fr 1.4fr 1fr auto",
                        gap: 12,
                        padding: "10px 18px",
                        background: "var(--cl-surface-subtle)",
                        borderBottom: "1px solid var(--cl-border-subtle)",
                        fontSize: 12,
                        fontWeight: 500,
                        color: "var(--cl-text-muted)",
                      }}
                    >
                      <span>Name</span>
                      <span>Organization</span>
                      <span>Email</span>
                      <span>Mobile</span>
                      <span>Role</span>
                    </div>
                    {items.map((c) => {
                      const role = String(c.role_in_contract || "contact");
                      const isSigner =
                        c.is_authorized_signatory ||
                        role.includes("sign") ||
                        role.includes("authorized");
                      const roleLabel =
                        role.charAt(0).toUpperCase() + role.slice(1).replaceAll("_", " ");
                      return (
                        <div
                          key={c.id}
                          className="cl-list-row"
                          style={{
                            minWidth: 560,
                            display: "grid",
                            gridTemplateColumns: "1.1fr 1.2fr 1.4fr 1fr auto",
                            gap: 12,
                            padding: "12px 18px",
                          }}
                        >
                          <span style={{ fontWeight: 500, color: "var(--cl-text)" }}>
                            {c.full_name}
                          </span>
                          <span style={{ color: "var(--cl-text-secondary)" }}>
                            {c.counterparty_id ? (
                              <Link
                                href={`/counterparties/${c.counterparty_id}`}
                                style={{ color: "var(--cl-text-secondary)" }}
                              >
                                {c.organization_name || "—"}
                              </Link>
                            ) : (
                              c.organization_name || "—"
                            )}
                          </span>
                          <span
                            className="font-mono-meta"
                            style={{ color: "var(--cl-text-muted)", overflowWrap: "anywhere" }}
                          >
                            {c.email || "—"}
                          </span>
                          <span
                            className="font-mono-meta"
                            style={{ color: "var(--cl-text-muted)" }}
                          >
                            {c.phone || "—"}
                          </span>
                          <StatusBadge tone={isSigner ? "success" : "neutral"}>
                            {roleLabel}
                          </StatusBadge>
                        </div>
                      );
                    })}
                  </div>
                );

              return (
                <>
                  <div className="cl-panel">
                    <div className="cl-panel-header">
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <h2 className="cl-panel-title">Internal Party (Authorized Signatory)</h2>
                        <span className="cl-count-pill">{internalContacts.length}</span>
                      </div>
                      <Link href="/counterparties" style={{ fontSize: 12.5, fontWeight: 500 }}>
                        Manage organizations
                      </Link>
                    </div>
                    {renderPersonTable(
                      internalContacts,
                      "No internal signatory attached yet. Select an internal party contact when creating or updating the contract."
                    )}
                  </div>

                  <div className="cl-panel">
                    <div className="cl-panel-header">
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <h2 className="cl-panel-title">External Party Signatory & Contacts</h2>
                        <span className="cl-count-pill">{externalContacts.length}</span>
                      </div>
                    </div>
                    {renderPersonTable(
                      externalContacts,
                      "No external party signatory attached yet."
                    )}
                  </div>

                  <div className="cl-panel">
                    <div className="cl-panel-header">
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <h2 className="cl-panel-title">Organizations involved</h2>
                        <span className="cl-count-pill">
                          {(contract.parties || []).length}
                        </span>
                      </div>
                    </div>
                    {(contract.parties || []).length === 0 ? (
                      <div
                        className="cl-panel-body"
                        style={{ fontSize: 12.5, color: "var(--cl-text-muted)" }}
                      >
                        No organizations attached to this contract yet.
                      </div>
                    ) : (
                      (contract.parties || []).map((party) => {
                        const role = String(party.party_role || "");
                        const roleLabel =
                          role === "internal"
                            ? "Internal Party"
                            : role
                              ? `${role.charAt(0).toUpperCase()}${role.slice(1)}`
                              : "Party";
                        return (
                          <div key={party.id} className="cl-list-row">
                            <div style={{ minWidth: 0 }}>
                              <Link
                                href={`/counterparties/${party.counterparty_id}`}
                                style={{
                                  fontWeight: 500,
                                  fontSize: 13,
                                  color: "var(--cl-text)",
                                }}
                              >
                                {party.counterparty_name}
                              </Link>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 6,
                                  marginTop: 4,
                                  flexWrap: "wrap",
                                }}
                              >
                                <StatusBadge tone={role === "internal" ? "accent" : "neutral"}>
                                  {roleLabel}
                                </StatusBadge>
                                {party.is_primary ? (
                                  <StatusBadge tone="info">Primary</StatusBadge>
                                ) : null}
                              </div>
                            </div>
                            <Link href={`/counterparties/${party.counterparty_id}`}>
                              <Button size="small">View</Button>
                            </Link>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              );
            })()
          ) : viewMode === "collaboration" ? (
            <ContractDiscussion contractId={id} documents={allDocs} />
          ) : viewMode === "notes" ? (
            <ContractNotes contractId={id} />
          ) : viewMode === "obligations" ? (
            <ContractObligations contractId={id} canWrite={isDrafter} />
          ) : viewMode === "risk" ? (
            <ContractRiskAndClauses contractId={id} />
          ) : viewMode === "redline" ? (
            <ContractRedlineReview contractId={id} />
          ) : viewMode === "logs" ? (
            (() => {
              const pageSize = 20;
              const pageItems = filteredLogs.slice(
                (logPage - 1) * pageSize,
                logPage * pageSize
              );
              return (
                <div className="cl-panel">
                  <div
                    className="cl-panel-header"
                    style={{ flexWrap: "wrap", gap: 10 }}
                  >
                    <h2 className="cl-panel-title">
                      Review, Approval and Activity Logs
                    </h2>
                    <Segmented
                      size="small"
                      value={logFilter}
                      onChange={(val) => {
                        setLogFilter(val);
                        setLogPage(1);
                      }}
                      options={[
                        { label: "All", value: "all" },
                        { label: "Approvals", value: "approvals" },
                        { label: "Versions", value: "versions" },
                        { label: "Signing", value: "signing" },
                      ]}
                    />
                  </div>
                  {pageItems.length === 0 ? (
                    <div
                      className="cl-panel-body"
                      style={{
                        fontSize: 13,
                        color: "var(--cl-text-muted)",
                        textAlign: "center",
                        padding: "28px 16px",
                      }}
                    >
                      No activity recorded for this filter.
                    </div>
                  ) : (
                    pageItems.map((ev) => {
                      const detail = formatActivityDetail(ev);
                      const matchingApproval =
                        ev.resource_type === "approval_request"
                          ? approvals.find((r) => r.id === ev.resource_id)
                          : null;
                      const raw =
                        ev.action === "approval.requested" &&
                        matchingApproval?.status === "pending"
                          ? "Pending"
                          : ev.after_state?.request_status ||
                            ev.after_state?.status ||
                            "Recorded";
                      const label =
                        typeof raw === "string" && raw.length > 0
                          ? raw.charAt(0).toUpperCase() + raw.slice(1)
                          : raw;
                      const tone =
                        raw === "approved" || raw === "completed"
                          ? "success"
                          : raw === "Pending" || raw === "pending"
                            ? "warning"
                            : raw === "rejected"
                              ? "danger"
                              : "neutral";
                      const canRenotifyApproval =
                        ev.action === "approval.requested" &&
                        matchingApproval?.status === "pending" &&
                        hasPermission("contracts:contract:write");
                      const canRemindSig =
                        ev.action === "signature.request.sent" &&
                        ev.resource_id &&
                        hasPermission("signatures:signature:send");

                      return (
                        <div
                          key={ev.id}
                          className="cl-list-row"
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "flex-start",
                            gap: 12,
                            flexWrap: "wrap",
                          }}
                        >
                          <div style={{ minWidth: 0, flex: "1 1 260px" }}>
                            <div
                              style={{
                                fontWeight: 500,
                                fontSize: 13.5,
                                color: "var(--cl-text)",
                                overflowWrap: "anywhere",
                              }}
                            >
                              {formatActivityLabel(ev.action)}
                            </div>
                            {detail ? (
                              <div
                                style={{
                                  fontSize: 12.5,
                                  color: "var(--cl-text-secondary)",
                                  marginTop: 2,
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {detail}
                              </div>
                            ) : null}
                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                alignItems: "center",
                                gap: "2px 8px",
                                fontSize: 12,
                                color: "var(--cl-text-muted)",
                                marginTop: 4,
                                overflowWrap: "anywhere",
                              }}
                            >
                              <span style={{ color: "var(--cl-text-secondary)" }}>
                                {ev.actor_name || "System"}
                              </span>
                              {ev.actor_email ? <span>{ev.actor_email}</span> : null}
                              <span className="font-mono-meta">
                                {ev.created_at
                                  ? new Date(ev.created_at).toLocaleString()
                                  : "—"}
                              </span>
                            </div>
                          </div>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              flexShrink: 0,
                            }}
                          >
                            <StatusBadge tone={tone}>{label}</StatusBadge>
                            {canRenotifyApproval ? (
                              <Button
                                size="small"
                                icon={<Send size={12} />}
                                loading={renotifyingId === ev.id}
                                onClick={async () => {
                                  setRenotifyingId(ev.id);
                                  try {
                                    const res = await apiRequest(
                                      `/approvals/${ev.resource_id}/renotify`,
                                      { method: "POST" }
                                    );
                                    queryClient.invalidateQueries({
                                      queryKey: [
                                        "contract-timeline",
                                        activeOrganizationId,
                                        id,
                                      ],
                                    });
                                    notify({
                                      title: `Renotified ${res.count} pending assignee(s)`,
                                      tone: "success",
                                    });
                                  } catch (err) {
                                    notify({
                                      title: "Renotify failed",
                                      description: err.message,
                                      tone: "danger",
                                    });
                                  } finally {
                                    setRenotifyingId(null);
                                  }
                                }}
                              >
                                Renotify
                              </Button>
                            ) : canRemindSig ? (
                              <Button
                                size="small"
                                icon={<Send size={12} />}
                                loading={renotifyingId === ev.id}
                                onClick={async () => {
                                  setRenotifyingId(ev.id);
                                  try {
                                    const res = await apiRequest(
                                      `/signatures/requests/${ev.resource_id}/remind`,
                                      { method: "POST" }
                                    );
                                    queryClient.invalidateQueries({
                                      queryKey: [
                                        "contract-timeline",
                                        activeOrganizationId,
                                        id,
                                      ],
                                    });
                                    notify({
                                      title: `Reminded ${res.count} pending signer(s)`,
                                      tone: "success",
                                    });
                                  } catch (err) {
                                    notify({
                                      title: "Reminder failed",
                                      description: err.message,
                                      tone: "danger",
                                    });
                                  } finally {
                                    setRenotifyingId(null);
                                  }
                                }}
                              >
                                Remind
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })
                  )}
                  {filteredLogs.length > pageSize ? (
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "flex-end",
                        padding: "12px 16px",
                        borderTop: "1px solid var(--cl-border-subtle)",
                      }}
                    >
                      <Pagination
                        size="small"
                        current={logPage}
                        pageSize={pageSize}
                        total={filteredLogs.length}
                        showSizeChanger={false}
                        onChange={setLogPage}
                      />
                    </div>
                  ) : null}
                </div>
              );
            })()
          ) : (
            <>
              {/* Pending Reviewer / Approver Actions */}
              {approvals.map((round) =>
                (round.decisions || []).map((d) => {
                  const isMine = user?.id && d.approver_user_id === user.id;
                  if (!(isMine && d.is_current_turn)) return null;
                  return (
                    <Alert
                      key={d.id}
                      type="info"
                      showIcon
                      title={
                        <span>
                          Action required:{" "}
                          <strong>
                            {round.review_type === "review" ? "Review" : "Approval"}
                          </strong>{" "}
                          — {round.title}
                          {round.instructions ? (
                            <span
                              style={{
                                display: "block",
                                fontSize: 12.5,
                                fontWeight: 400,
                                color: "var(--cl-text-secondary)",
                                marginTop: 2,
                              }}
                            >
                              Remarks: {round.instructions}
                            </span>
                          ) : null}
                        </span>
                      }
                      action={
                        <Space size={6}>
                          <Button
                            type="primary"
                            size="small"
                            icon={<Check size={13} />}
                            onClick={() => {
                              setDecisionRemarks("");
                              setDecisionTarget({
                                roundId: round.id,
                                title: round.title,
                                decision: "approved",
                              });
                            }}
                          >
                            Approve
                          </Button>
                          <Button
                            size="small"
                            icon={<RotateCcw size={13} />}
                            onClick={() => {
                              setDecisionRemarks("");
                              setDecisionTarget({
                                roundId: round.id,
                                title: round.title,
                                decision: "revision_requested",
                              });
                            }}
                          >
                            Return
                          </Button>
                          <Button
                            danger
                            size="small"
                            icon={<X size={13} />}
                            onClick={() => {
                              setDecisionRemarks("");
                              setDecisionTarget({
                                roundId: round.id,
                                title: round.title,
                                decision: "rejected",
                              });
                            }}
                          >
                            Reject
                          </Button>
                        </Space>
                      }
                    />
                  );
                })
              )}

              {/* Final Agreement PDF Card (paired with Review / Approval stamps; NO Edit in Desktop) */}
              {finalPdfDocs.map((doc) => (
                <DocumentVersionHistory
                  key={doc.id}
                  documentId={doc.id}
                  documentTitle={doc.title}
                  currentVersionNumber={doc.current_version_number}
                  canEdit={canEditOfficial}
                  allowDesktopEdit={false}
                  headerExtra={
                    canEditOfficial ? (
                      <Button
                        size="small"
                        icon={<RefreshCw size={13} />}
                        loading={buildingFinal}
                        onClick={handleBuildFinal}
                      >
                        Rebuild PDF
                      </Button>
                    ) : null
                  }
                  onPreviewVersion={(ver) => openPreview(doc, ver)}
                  onChanged={refreshContractWorkspace}
                />
              ))}

              {/* Editable Main Agreement DOCX Card */}
              {editableDocs.map((doc) => (
                <DocumentVersionHistory
                  key={doc.id}
                  documentId={doc.id}
                  documentTitle={doc.title}
                  currentVersionNumber={doc.current_version_number}
                  canEdit={canEditOfficial}
                  allowDesktopEdit
                  onPreviewVersion={(ver) => openPreview(doc, ver)}
                  onChanged={refreshContractWorkspace}
                />
              ))}

              {/* Preview Box */}
              {previewDoc ? (
                <Card
                  title={`${previewDoc.title} (v${previewDoc.current_version_number})`}
                  extra={
                    <Button size="small" onClick={() => setPreviewDoc(null)}>
                      Close Preview
                    </Button>
                  }
                  styles={{ body: { padding: 8 } }}
                >
                  <DocumentFileViewer
                    url={previewUrl}
                    mimeType={previewDoc.current_version?.mime_type || ""}
                    filename={
                      previewDoc.current_version?.original_filename || previewDoc.title
                    }
                    fallbackText={previewDoc.current_version?.extracted_text || ""}
                  />
                </Card>
              ) : null}

              {/* Stamp Paper Compact Bar */}
              <Card styles={{ body: { padding: "12px 16px" } }}>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>Stamp Paper (PDF)</div>
                    <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                      {latestStamp
                        ? `${latestStamp.title} — fixed as Page 1 in review, approval, signing & download.`
                        : "Not uploaded. Automatically fixed as Page 1 in review, approval, signing & download."}
                    </div>
                  </div>
                  <Space wrap size={8}>
                    {latestStamp ? (
                      <Button
                        size="small"
                        icon={<Eye size={13} />}
                        onClick={() => openPreview(latestStamp)}
                      >
                        Preview
                      </Button>
                    ) : null}
                    {canEditOfficial ? (
                      <Upload
                        showUploadList={false}
                        accept="application/pdf,.pdf"
                        beforeUpload={(file) => {
                          if (latestStamp) setReplaceStampFile(file);
                          else uploadStampPaper(file);
                          return false;
                        }}
                      >
                        <Button
                          size="small"
                          loading={uploadingStamp}
                          icon={<UploadIcon size={13} />}
                        >
                          {latestStamp ? "Replace PDF" : "Upload PDF"}
                        </Button>
                      </Upload>
                    ) : null}
                  </Space>
                </div>
              </Card>

              {/* Side-by-side Supporting Documents & Tasks */}
            <div className={isDrafter ? "cl-two-col" : undefined}>
                <Card
                  title={`Supporting Documents (${supportingDocs.length})`}
                  extra={
                    canUploadSupporting ? (
                      <FileDropzone
                        compact
                        contractId={id}
                        documentType="supporting_document"
                        onUploaded={() =>
                          queryClient.invalidateQueries({
                            queryKey: ["contract-documents", activeOrganizationId, id],
                          })
                        }
                      />
                    ) : null
                  }
                  styles={{ body: { padding: 14 } }}
                >
                  {supportingDocs.length === 0 ? (
                    <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                      Kept separate from the main agreement and hidden from external signers.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {supportingDocs.map((s) => (
                        <div
                          key={s.id}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                            padding: "6px 10px",
                            border: "1px solid var(--cl-border)",
                            borderRadius: 6,
                            fontSize: 12,
                          }}
                        >
                          <span style={{ fontWeight: 500 }}>{s.title}</span>
                          <Space size={4}>
                            <Button
                              type="link"
                              size="small"
                              onClick={() => openPreview(s)}
                              style={{ padding: 0 }}
                            >
                              Preview
                            </Button>
                            <Button
                              type="link"
                              size="small"
                              onClick={() => downloadLatest(s)}
                              style={{ padding: 0 }}
                            >
                              Download
                            </Button>
                          </Space>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>

              {/* Dedicated Review & Approval Log (all stages) */}
              <Card
                title={`Review & Approval Log (${stageLogRows.length})`}
                styles={{ body: { padding: 0 } }}
              >
                <div style={{ overflowX: "auto" }}>
                  <table className="cl-table" style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr>
                        <th style={{ padding: "10px 16px", textAlign: "left", fontSize: 12, color: "var(--cl-text-muted)", borderBottom: "1px solid var(--cl-border)" }}>
                          Stage
                        </th>
                        <th style={{ padding: "10px 16px", textAlign: "left", fontSize: 12, color: "var(--cl-text-muted)", borderBottom: "1px solid var(--cl-border)" }}>
                          User
                        </th>
                        <th style={{ padding: "10px 16px", textAlign: "left", fontSize: 12, color: "var(--cl-text-muted)", borderBottom: "1px solid var(--cl-border)" }}>
                          Status
                        </th>
                        <th style={{ padding: "10px 16px", textAlign: "left", fontSize: 12, color: "var(--cl-text-muted)", borderBottom: "1px solid var(--cl-border)" }}>
                          Remarks
                        </th>
                        <th style={{ padding: "10px 16px", textAlign: "right", fontSize: 12, color: "var(--cl-text-muted)", borderBottom: "1px solid var(--cl-border)" }}>
                          Timestamp
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {stageLogRows.map((row, idx) => (
                        <tr
                          key={row.id}
                          style={{
                            borderBottom:
                              idx < stageLogRows.length - 1
                                ? "1px solid var(--cl-border)"
                                : "none",
                          }}
                        >
                          <td style={{ padding: "10px 16px", fontSize: 13 }}>
                            <StatusBadge tone={row.tone}>{row.stage}</StatusBadge>
                          </td>
                          <td style={{ padding: "10px 16px", fontSize: 13, fontWeight: 500 }}>
                            {row.user}
                          </td>
                          <td style={{ padding: "10px 16px", fontSize: 12.5 }}>
                            <StatusBadge
                              tone={
                                ["approved", "signed", "completed"].includes(row.status)
                                  ? "success"
                                  : ["rejected", "declined", "stopped"].includes(row.status)
                                    ? "danger"
                                    : ["pending", "revision_requested"].includes(row.status)
                                      ? "warning"
                                      : "neutral"
                              }
                            >
                              {String(row.status || "").replace(/_/g, " ")}
                            </StatusBadge>
                          </td>
                          <td
                            style={{
                              padding: "10px 16px",
                              fontSize: 12.5,
                              color: "var(--cl-text-secondary)",
                            }}
                          >
                            {row.remarks}
                          </td>
                          <td
                            className="font-mono-meta"
                            style={{
                              padding: "10px 16px",
                              fontSize: 12,
                              color: "var(--cl-text-muted)",
                              textAlign: "right",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {row.timestamp ? new Date(row.timestamp).toLocaleString() : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
        </div>
      </div>

      {/* Edit Contract Metadata Modal */}
      {/* Contextual AI Assistant Right-Side Drawer (Full-screen on mobile) */}
      <Drawer
        open={aiDrawerOpen}
        onClose={() => setAiDrawerOpen(false)}
        placement="right"
        title="AI Assistant"
        size="large"
        closeIcon={<X size={16} />}
        styles={{ body: { padding: 14 } }}
      >
        <ContractAiAssistant
          contractId={id}
          contractTitle={contract.title}
          documents={allDocs}
          onOpenCitation={(cit) => {
            const targetDoc = allDocs.find((d) => d.id === cit.document_id);
            if (targetDoc) {
              setAiDrawerOpen(false);
              setViewMode("workspace");
              openPreview(
                targetDoc,
                cit.version_id
                  ? { id: cit.version_id, version_number: cit.version_number }
                  : null
              );
            }
          }}
        />
      </Drawer>

      <EditContractModal
        open={editOpen}
        contract={contract}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: ["contract", activeOrganizationId, id] });
          queryClient.invalidateQueries({ queryKey: ["contracts"] });
          queryClient.invalidateQueries({ queryKey: ["contract-timeline", activeOrganizationId, id] });
        }}
      />

      {/* Confirm Stamp Paper Replace */}
      <Modal
        open={Boolean(replaceStampFile)}
        onCancel={() => setReplaceStampFile(null)}
        title="Replace existing stamp paper?"
        closeIcon={<X size={16} />}
        onOk={() => uploadStampPaper(replaceStampFile)}
        okText="Confirm Replace"
        confirmLoading={uploadingStamp}
      >
        <p style={{ fontSize: 13 }}>
          A stamp paper PDF is already attached. Replacing it will upload{" "}
          <strong>{replaceStampFile?.name}</strong> while preserving the previous file in
          history.
        </p>
      </Modal>

      {/* Stop Contract Modal */}
      <Modal
        open={stopOpen}
        onCancel={() => setStopOpen(false)}
        title="Stop contract"
        closeIcon={<X size={16} />}
        onOk={handleStop}
        okText="Confirm Stop"
        okButtonProps={{ danger: true }}
        confirmLoading={stopping}
      >
        <p style={{ fontSize: 13, color: "var(--cl-text-muted)" }}>
          Stopping preserves the contract, documents, versions, assignments, and audit
          history.
        </p>
        <FormField label="Reason" htmlFor="stop-reason" required>
          <Input.TextArea
            id="stop-reason"
            rows={3}
            value={stopReason}
            onChange={(e) => setStopReason(e.target.value)}
            placeholder="Explain why this contract is being stopped..."
          />
        </FormField>
      </Modal>

      {/* Reviewer / Approver Decision Modal */}
      <Modal
        open={Boolean(decisionTarget)}
        onCancel={() => setDecisionTarget(null)}
        title={
          decisionTarget?.decision === "approved"
            ? "Approve"
            : decisionTarget?.decision === "revision_requested"
              ? "Return for revision"
              : "Reject"
        }
        closeIcon={<X size={16} />}
        onOk={handleDecisionSubmit}
        okText="Confirm"
        confirmLoading={deciding}
      >
        <p style={{ fontSize: 13, color: "var(--cl-text-muted)", marginBottom: 10 }}>
          {decisionTarget?.title}
        </p>
        <FormField
          label={
            decisionTarget?.decision === "approved" ? "Remarks (optional)" : "Remarks"
          }
          htmlFor="dec-remarks"
          required={decisionTarget?.decision !== "approved"}
        >
          <Input.TextArea
            id="dec-remarks"
            rows={3}
            value={decisionRemarks}
            onChange={(e) => setDecisionRemarks(e.target.value)}
          />
        </FormField>
      </Modal>
    </div>
  );
}
