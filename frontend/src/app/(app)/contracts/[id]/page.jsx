"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Archive,
  Copy,
  FilePlus2,
  FileText,
  GitFork,
  History,
  MessageSquare,
  RefreshCw,
  Sparkles,
  XOctagon,
} from "lucide-react";
import { FileDropzone } from "@/components/documents/FileDropzone";
import { Badge, StatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function ContractDetailPage({ params }) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [drawerMode, setDrawerMode] = useState(null);
  const [transitionReason, setTransitionReason] = useState("");
  const [targetStatusId, setTargetStatusId] = useState("");

  const contractQuery = useQuery({
    queryKey: ["contract", activeOrganizationId, id],
    queryFn: () => apiRequest(`/contracts/${id}`),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const statusesQuery = useQuery({
    queryKey: ["contract-statuses", activeOrganizationId],
    queryFn: () => apiRequest("/contracts/statuses"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const historyQuery = useQuery({
    queryKey: ["contract-history", activeOrganizationId, id],
    queryFn: () => apiRequest(`/contracts/${id}/status-history`),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const timelineQuery = useQuery({
    queryKey: ["contract-timeline", activeOrganizationId, id],
    queryFn: () => apiRequest(`/contracts/${id}/timeline`),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const contractDocsQuery = useQuery({
    queryKey: ["contract-documents", activeOrganizationId, id],
    queryFn: () => apiRequest(`/documents?contract_id=${id}`),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const contract = contractQuery.data;

  async function handleTransition(e) {
    e.preventDefault();
    if (!targetStatusId) return;
    try {
      await apiRequest(`/contracts/${id}/transition`, {
        method: "POST",
        body: JSON.stringify({
          target_status_id: targetStatusId,
          reason: transitionReason || null,
        }),
      });
      setTransitionReason("");
      queryClient.invalidateQueries({ queryKey: ["contract", activeOrganizationId, id] });
      queryClient.invalidateQueries({ queryKey: ["contract-history", activeOrganizationId, id] });
      queryClient.invalidateQueries({ queryKey: ["contract-timeline", activeOrganizationId, id] });
      notify({ title: "Status updated", tone: "success" });
    } catch (err) {
      notify({ title: "Transition blocked", description: err.message, tone: "danger" });
    }
  }

  async function handleLifecycleAction(endpoint, label) {
    try {
      const res = await apiRequest(`/contracts/${id}/${endpoint}`, {
        method: "POST",
        body: JSON.stringify({ reason: `${label} from workspace` }),
      });
      notify({ title: `${label} completed`, tone: "success" });
      if (endpoint === "renew" || endpoint === "amend" || endpoint === "duplicate") {
        router.push(`/contracts/${res.id}`);
      } else {
        queryClient.invalidateQueries({ queryKey: ["contract", activeOrganizationId, id] });
      }
    } catch (err) {
      notify({ title: `${label} failed`, description: err.message, tone: "danger" });
    }
  }

  if (!contract) {
    return (
      <div className="mx-auto max-w-5xl text-sm text-[var(--text-secondary)]">
        {contractQuery.isLoading ? "Loading contract workspace..." : "Contract unavailable."}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex items-center justify-between">
        <Link
          href="/contracts"
          className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Contracts
        </Link>
        <div className="flex items-center gap-2">
          <Button
            variant={drawerMode === "ai" ? "primary" : "outline"}
            size="sm"
            onClick={() => setDrawerMode((m) => (m === "ai" ? null : "ai"))}
          >
            <Sparkles className="h-3.5 w-3.5" />
            AI Assistant
          </Button>
          <Button
            variant={drawerMode === "comments" ? "primary" : "outline"}
            size="sm"
            onClick={() => setDrawerMode((m) => (m === "comments" ? null : "comments"))}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Collaboration
          </Button>
        </div>
      </div>

      {/* Header Bar */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 font-mono-meta text-xs">
                {contract.contract_number}
              </span>
              <Badge tone="neutral">{contract.category_name}</Badge>
              <StatusPill
                status={contract.status_name}
                tone={contract.status_color_token || "neutral"}
              />
            </div>
            <h1 className="text-xl font-semibold text-[var(--text-primary)]">
              {contract.title}
            </h1>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleLifecycleAction("duplicate", "Duplicate")}
            >
              <Copy className="h-3.5 w-3.5" />
              Duplicate
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleLifecycleAction("amend", "Amendment")}
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              Amend
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleLifecycleAction("renew", "Renewal")}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Renew
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleLifecycleAction("archive", "Archive")}
            >
              <Archive className="h-3.5 w-3.5" />
              Archive
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => handleLifecycleAction("terminate", "Terminate")}
            >
              <XOctagon className="h-3.5 w-3.5" />
              Terminate
            </Button>
          </div>
        </div>

        {/* Flexible Status Switcher (forward, backward, reopen) */}
        <form
          onSubmit={handleTransition}
          className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3"
        >
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            Move status (forward, backward, or reopen):
          </span>
          <select
            value={targetStatusId}
            onChange={(e) => setTargetStatusId(e.target.value)}
            className="h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs"
          >
            <option value="">Select target status...</option>
            {(statusesQuery.data || []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <Input
            value={transitionReason}
            onChange={(e) => setTransitionReason(e.target.value)}
            placeholder="Optional transition note / reason"
            className="h-8 max-w-64 text-xs"
          />
          <Button type="submit" size="sm" variant="secondary">
            Apply Transition
          </Button>
        </form>
      </div>

      {/* Adaptive Split Workspace */}
      <div className={drawerMode ? "grid gap-5 lg:grid-cols-[1fr_340px]" : ""}>
        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview">Overview & Metadata</TabsTrigger>
            <TabsTrigger value="documents">
              <FileText className="mr-1.5 h-3.5 w-3.5" />
              Documents
            </TabsTrigger>
            <TabsTrigger value="parties">Parties & Contacts</TabsTrigger>
            <TabsTrigger value="history">
              <History className="mr-1.5 h-3.5 w-3.5" />
              Status History
            </TabsTrigger>
            <TabsTrigger value="timeline">Audit Timeline</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="mt-4">
            <div className="grid gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:grid-cols-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Contract Value
                </div>
                <div className="mt-1 font-mono-meta text-sm font-medium tabular-nums">
                  {contract.contract_value
                    ? `${contract.currency} ${Number(contract.contract_value).toLocaleString()}`
                    : "Not specified"}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Effective / Expiry
                </div>
                <div className="mt-1 font-mono-meta text-xs">
                  {contract.effective_date || "—"} → {contract.expiry_date || "—"}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Auto-Renew
                </div>
                <div className="mt-1 text-sm">
                  {contract.auto_renew ? "Enabled" : "Manual"}
                </div>
              </div>
              <div className="sm:col-span-3 border-t border-[var(--border-subtle)] pt-3">
                <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Tags
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {contract.tags?.length > 0 ? (
                    contract.tags.map((t) => (
                      <Badge key={t} tone="neutral">
                        {t}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-xs text-[var(--text-muted)]">No tags</span>
                  )}
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="documents" className="mt-4 space-y-4">
            <FileDropzone
              contractId={id}
              onUploaded={() => {
                queryClient.invalidateQueries({
                  queryKey: ["contract-documents", activeOrganizationId, id],
                });
              }}
            />
            <DataTable
              columns={[
                {
                  key: "title",
                  header: "Title",
                  render: (d) => (
                    <Link href="/documents" className="font-medium text-[var(--accent-primary)] hover:underline">
                      {d.title}
                    </Link>
                  ),
                },
                {
                  key: "current_version_number",
                  header: "Version",
                  render: (d) => <Badge tone="neutral">v{d.current_version_number}</Badge>,
                },
                {
                  key: "processing",
                  header: "Status",
                  render: (d) => (
                    <StatusPill
                      status={d.current_version?.processing_status || "pending"}
                      tone={d.current_version?.processing_status === "completed" ? "success" : "neutral"}
                    />
                  ),
                },
              ]}
              rows={contractDocsQuery.data?.items || []}
              emptyTitle="No documents attached to this contract"
            />
          </TabsContent>

          <TabsContent value="parties" className="mt-4">
            <DataTable
              columns={[
                {
                  key: "counterparty_name",
                  header: "Counterparty",
                  render: (p) => (
                    <Link
                      href={`/counterparties/${p.counterparty_id}`}
                      className="font-medium text-[var(--accent-primary)] hover:underline"
                    >
                      {p.counterparty_name}
                    </Link>
                  ),
                },
                { key: "party_role", header: "Role" },
                {
                  key: "is_primary",
                  header: "Primary",
                  render: (p) => (p.is_primary ? <Badge tone="info">Primary</Badge> : "—"),
                },
              ]}
              rows={contract.parties || []}
              emptyTitle="No counterparties linked"
            />
          </TabsContent>

          <TabsContent value="history" className="mt-4">
            <DataTable
              columns={[
                {
                  key: "from_status_name",
                  header: "From",
                  render: (h) => h.from_status_name || "Initial",
                },
                { key: "to_status_name", header: "To" },
                { key: "reason", header: "Reason" },
                {
                  key: "created_at",
                  header: "Timestamp",
                  cellClassName: "font-mono-meta text-xs",
                },
              ]}
              rows={historyQuery.data || []}
              emptyTitle="No transitions yet"
            />
          </TabsContent>

          <TabsContent value="timeline" className="mt-4">
            <DataTable
              columns={[
                { key: "action", header: "Event", cellClassName: "font-mono-meta text-xs" },
                {
                  key: "created_at",
                  header: "Time",
                  cellClassName: "font-mono-meta text-xs",
                },
              ]}
              rows={timelineQuery.data || []}
              emptyTitle="No audit events"
            />
          </TabsContent>
        </Tabs>

        {drawerMode ? (
          <aside className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {drawerMode === "ai" ? "AI Contract Intelligence" : "Collaboration"}
              </span>
              <GitFork className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {drawerMode === "ai"
                ? "AI extraction, risk playbooks, and page-cited RAG Q&A connect directly in Phase 11."
                : "Threaded contract comments, @mentions, and action items connect directly in Phase 8."}
            </p>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
