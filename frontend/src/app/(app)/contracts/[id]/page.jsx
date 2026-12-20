"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArrowLeft,
  CalendarClock,
  Copy,
  Eye,
  FilePlus2,
  FileText,
  History,
  MessageSquare,
  PenLine,
  RefreshCw,
  ScanSearch,
  Shield,
  Users,
  XOctagon,
} from "lucide-react";
import { ContractContextDrawer } from "@/components/contracts/ContractContextDrawer";
import { DocumentVersionHistory } from "@/components/contracts/DocumentVersionHistory";
import { DataTable } from "@/components/data-table";
import { FileDropzone } from "@/components/documents/FileDropzone";
import { PdfViewer } from "@/components/documents/PdfViewer";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function ContractDetailPage({ params }) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [drawerMode, setDrawerMode] = useState("ai");
  const [transitionReason, setTransitionReason] = useState("");
  const [targetStatusId, setTargetStatusId] = useState("");
  const [previewDoc, setPreviewDoc] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);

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

  const signaturesQuery = useQuery({
    queryKey: ["contract-signatures", activeOrganizationId, id],
    queryFn: () => apiRequest("/signatures/requests"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const contract = contractQuery.data;
  const contractSignatures = (signaturesQuery.data || []).filter(
    (s) => s.contract_id === id
  );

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

  async function handleOpenDocPreview(doc) {
    setPreviewDoc(doc);
    setPreviewUrl(null);
    if (doc.current_version_id) {
      try {
        const res = await apiRequest(
          `/documents/${doc.id}/versions/${doc.current_version_id}/download-url`
        );
        setPreviewUrl(res.download_url);
      } catch {
        setPreviewUrl(null);
      }
    }
  }

  if (!contract) {
    return (
      <div className="w-full space-y-4">
        <Link
          href="/contracts"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          Back to Contracts
        </Link>
        <div className="rounded-[8px] border border-border bg-card p-8 text-sm text-muted-foreground">
          {contractQuery.isLoading ? "Loading contract workspace..." : "Contract unavailable."}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full space-y-5">
      {/* Breadcrumb & Contextual Panel Toggles */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Breadcrumb>
          <BreadcrumbList className="text-xs">
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link href="/contracts">Contracts</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage className="font-mono-meta">
                {contract.contract_number}
              </BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <div className="flex items-center gap-2">
          <Button
            variant={drawerMode === "ai" ? "subtle" : "outline"}
            size="sm"
            onClick={() => setDrawerMode((m) => (m === "ai" ? null : "ai"))}
          >
            <ScanSearch className="size-4" />
            AI Review
          </Button>
          <Button
            variant={drawerMode === "comments" ? "subtle" : "outline"}
            size="sm"
            onClick={() => setDrawerMode((m) => (m === "comments" ? null : "comments"))}
          >
            <MessageSquare className="size-4" />
            Comments
          </Button>
        </div>
      </div>

      {/* Clean Header & Inline Transition Bar */}
      <div className="space-y-4 border-b border-border pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-[5px] border border-border bg-secondary px-2 py-0.5 font-mono-meta text-[11.5px] font-medium text-foreground">
                {contract.contract_number}
              </span>
              <StatusBadge tone="neutral">{contract.category_name}</StatusBadge>
              <StatusPill
                status={contract.status_name}
                tone={contract.status_color_token || "neutral"}
              />
            </div>
            <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.025em] text-foreground">
              {contract.title}
            </h1>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleLifecycleAction("duplicate", "Duplicate")}
            >
              <Copy className="size-3.5" />
              Duplicate
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleLifecycleAction("amend", "Amendment")}
            >
              <FilePlus2 className="size-3.5" />
              Amend
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleLifecycleAction("renew", "Renewal")}
            >
              <RefreshCw className="size-3.5" />
              Renew
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleLifecycleAction("archive", "Archive")}
            >
              <Archive className="size-3.5" />
              Archive
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => handleLifecycleAction("terminate", "Terminate")}
            >
              <XOctagon className="size-3.5" />
              Terminate
            </Button>
          </div>
        </div>

        <form onSubmit={handleTransition} className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-medium text-muted-foreground">Stage:</span>
          <NativeSelect
            size="sm"
            value={targetStatusId}
            onChange={(e) => setTargetStatusId(e.target.value)}
            aria-label="Select target status"
            className="w-48"
          >
            <NativeSelectOption value="">Move to stage...</NativeSelectOption>
            {(statusesQuery.data || []).map((s) => (
              <NativeSelectOption key={s.id} value={s.id}>
                {s.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Input
            value={transitionReason}
            onChange={(e) => setTransitionReason(e.target.value)}
            placeholder="Transition note (optional)"
            className="h-8 max-w-xs text-xs"
          />
          <Button type="submit" size="sm" variant="secondary">
            Apply
          </Button>
        </form>
      </div>

      {/* Adaptive Split Workspace */}
      <div
        className={
          drawerMode
            ? "grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_350px] 2xl:grid-cols-[minmax(0,1fr)_390px]"
            : "w-full"
        }
      >
        <div className="min-w-0">
          <Tabs defaultValue="overview">
            <div className="overflow-x-auto border-b border-border">
              <TabsList variant="line" className="h-10">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="documents">
                  <FileText className="size-3.5" />
                  Documents ({contractDocsQuery.data?.items?.length || 0})
                </TabsTrigger>
                <TabsTrigger value="parties">
                  <Users className="size-3.5" />
                  Parties ({contract.parties?.length || 0})
                </TabsTrigger>
                <TabsTrigger value="signatures">
                  <PenLine className="size-3.5" />
                  Signatures ({contractSignatures.length})
                </TabsTrigger>
                <TabsTrigger value="history">
                  <History className="size-3.5" />
                  History
                </TabsTrigger>
                <TabsTrigger value="timeline">
                  <Shield className="size-3.5" />
                  Audit Trail
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="overview" className="mt-5 space-y-5">
              {/* Structured hairline-divided metadata strip */}
              <div className="grid overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-border">
                <div className="border-b border-border p-4 sm:border-r lg:border-b-0">
                  <div className="text-xs font-medium text-muted-foreground">
                    Value
                  </div>
                  <div className="mt-1.5 font-mono-meta text-base font-semibold tabular-nums text-foreground">
                    {contract.contract_value
                      ? `${contract.currency} ${Number(contract.contract_value).toLocaleString()}`
                      : "—"}
                  </div>
                </div>
                <div className="border-b border-border p-4 lg:border-b-0">
                  <div className="text-xs font-medium text-muted-foreground">
                    Effective date
                  </div>
                  <div className="mt-1.5 font-mono-meta text-[13px] font-medium text-foreground">
                    {contract.effective_date || "—"}
                  </div>
                </div>
                <div className="border-b border-border p-4 sm:border-r sm:border-b-0">
                  <div className="text-xs font-medium text-muted-foreground">
                    Expiry date
                  </div>
                  <div className="mt-1.5 font-mono-meta text-[13px] font-medium text-foreground">
                    {contract.expiry_date || "—"}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs font-medium text-muted-foreground">
                    Renewal
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                    <CalendarClock className="size-4 text-muted-foreground" strokeWidth={1.75} />
                    {contract.auto_renew ? "Auto renew" : "Manual"}
                  </div>
                </div>
              </div>

              {contract.source_template_name ? (
                <div className="flex items-center justify-between rounded-lg border border-border bg-card px-4 py-3 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">Template source:</span>
                    <Link
                      href="/templates"
                      className="font-medium text-foreground hover:underline"
                    >
                      {contract.source_template_name}
                    </Link>
                    {contract.source_template_version_number ? (
                      <StatusBadge tone="neutral">
                        v{contract.source_template_version_number}
                      </StatusBadge>
                    ) : null}
                  </div>
                  <span className="text-muted-foreground">Independent contract copy</span>
                </div>
              ) : null}

              <div className="rounded-lg border border-border bg-card p-5 space-y-4">
                <div>
                  <div className="text-xs font-medium text-muted-foreground">
                    Tags
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {contract.tags?.length > 0 ? (
                      contract.tags.map((t) => (
                        <StatusBadge key={t} tone="neutral">
                          {t}
                        </StatusBadge>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">None</span>
                    )}
                  </div>
                </div>

                {contract.description ? (
                  <>
                    <Separator />
                    <div>
                      <div className="text-xs font-medium text-muted-foreground">
                        Summary
                      </div>
                      <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                        {contract.description}
                      </p>
                    </div>
                  </>
                ) : null}
              </div>
            </TabsContent>

            <TabsContent value="documents" className="mt-5 space-y-4">
              {(contractDocsQuery.data?.items || []).map((d) => (
                <DocumentVersionHistory
                  key={d.id}
                  documentId={d.id}
                  documentTitle={d.title}
                  currentVersionNumber={d.current_version_number}
                  onPreviewVersion={async (ver) => {
                    setPreviewDoc({ ...d, current_version_number: ver.version_number, current_version: ver });
                    setPreviewUrl(null);
                    try {
                      const res = await apiRequest(
                        `/documents/${d.id}/versions/${ver.id}/download-url`
                      );
                      setPreviewUrl(res.download_url);
                    } catch {
                      setPreviewUrl(null);
                    }
                  }}
                  onChanged={() =>
                    queryClient.invalidateQueries({
                      queryKey: ["contract-documents", activeOrganizationId, id],
                    })
                  }
                />
              ))}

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
                    header: "Document",
                    render: (d) => (
                      <button
                        type="button"
                        onClick={() => handleOpenDocPreview(d)}
                        className="font-medium text-foreground hover:text-primary hover:underline"
                      >
                        {d.title}
                      </button>
                    ),
                  },
                  {
                    key: "current_version_number",
                    header: "Version",
                    render: (d) => (
                      <StatusBadge tone="neutral">v{d.current_version_number}</StatusBadge>
                    ),
                  },
                  {
                    key: "processing",
                    header: "Status",
                    render: (d) => (
                      <StatusPill
                        status={d.current_version?.processing_status || "pending"}
                        tone={
                          d.current_version?.processing_status === "completed"
                            ? "success"
                            : "neutral"
                        }
                      />
                    ),
                  },
                  {
                    key: "preview",
                    header: "",
                    align: "right",
                    render: (d) => (
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => handleOpenDocPreview(d)}
                      >
                        <Eye className="size-3.5" />
                        Preview
                      </Button>
                    ),
                  },
                ]}
                rows={contractDocsQuery.data?.items || []}
                emptyTitle="No documents attached"
                emptyDescription="Upload a PDF, DOCX, or executed agreement above."
              />

              {previewDoc ? (
                <Card className="gap-3 py-4">
                  <CardHeader className="flex flex-row items-center justify-between px-4 pb-0">
                    <CardTitle className="text-sm font-semibold">
                      {previewDoc.title} (v{previewDoc.current_version_number})
                    </CardTitle>
                    <Button size="xs" variant="ghost" onClick={() => setPreviewDoc(null)}>
                      Close Viewer
                    </Button>
                  </CardHeader>
                  <CardContent className="px-4">
                    <PdfViewer
                      url={
                        previewDoc.current_version?.mime_type === "application/pdf"
                          ? previewUrl
                          : null
                      }
                      fallbackText={previewDoc.current_version?.extracted_text || ""}
                    />
                  </CardContent>
                </Card>
              ) : null}
            </TabsContent>

            <TabsContent value="parties" className="mt-5">
              <DataTable
                columns={[
                  {
                    key: "counterparty_name",
                    header: "Counterparty",
                    render: (p) => (
                      <Link
                        href={`/counterparties/${p.counterparty_id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {p.counterparty_name}
                      </Link>
                    ),
                  },
                  { key: "party_role", header: "Role" },
                  {
                    key: "is_primary",
                    header: "Primary",
                    render: (p) =>
                      p.is_primary ? <StatusBadge tone="accent">Primary</StatusBadge> : "—",
                  },
                ]}
                rows={contract.parties || []}
                emptyTitle="No counterparties linked"
                emptyDescription="Link a counterparty organization to track contacts and signatories."
              />
            </TabsContent>

            <TabsContent value="signatures" className="mt-5 space-y-3">
              <div className="flex justify-end">
                <Button asChild size="sm" variant="outline">
                  <Link href="/signatures">Manage Signature Envelopes</Link>
                </Button>
              </div>
              <DataTable
                columns={[
                  { key: "title", header: "Envelope" },
                  {
                    key: "status",
                    header: "Status",
                    render: (s) => (
                      <StatusPill
                        status={s.status}
                        tone={s.status === "completed" ? "success" : "info"}
                      />
                    ),
                  },
                  {
                    key: "participants",
                    header: "Signers",
                    render: (s) =>
                      (s.participants || [])
                        .map((p) => `${p.name} (${p.status})`)
                        .join(", "),
                  },
                ]}
                rows={contractSignatures}
                emptyTitle="No signature requests sent"
                emptyDescription="Dispatch a signature envelope from the Signatures workspace."
              />
            </TabsContent>

            <TabsContent value="history" className="mt-5">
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
                emptyTitle="No status transitions recorded"
              />
            </TabsContent>

            <TabsContent value="timeline" className="mt-5">
              <DataTable
                columns={[
                  { key: "action", header: "Event", cellClassName: "font-mono-meta text-xs" },
                  {
                    key: "created_at",
                    header: "Timestamp",
                    cellClassName: "font-mono-meta text-xs",
                  },
                ]}
                rows={timelineQuery.data || []}
                emptyTitle="No audit events recorded"
              />
            </TabsContent>
          </Tabs>
        </div>

        {drawerMode ? (
          <ContractContextDrawer
            contractId={id}
            mode={drawerMode}
            onClose={() => setDrawerMode(null)}
          />
        ) : null}
      </div>
    </div>
  );
}
