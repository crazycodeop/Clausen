"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Download,
  FileText,
  GitCompare,
  History,
  MessageSquare,
  RotateCcw,
  Search,
} from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FileDropzone } from "@/components/documents/FileDropzone";
import { PdfViewer } from "@/components/documents/PdfViewer";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function DocumentsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [query, setQuery] = useState("");
  const [selectedDocId, setSelectedDocId] = useState(null);
  const [downloadUrl, setDownloadUrl] = useState(null);
  const [compareFrom, setCompareFrom] = useState(1);
  const [compareTo, setCompareTo] = useState(2);
  const [diffResult, setDiffResult] = useState(null);
  const [commentBody, setCommentBody] = useState("");

  const docsQuery = useQuery({
    queryKey: ["documents", activeOrganizationId, query],
    queryFn: () => {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      return apiRequest(`/documents?${params.toString()}`);
    },
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const activeDoc =
    (docsQuery.data?.items || []).find((d) => d.id === selectedDocId) || null;

  const versionsQuery = useQuery({
    queryKey: ["document-versions", activeOrganizationId, selectedDocId],
    queryFn: () => apiRequest(`/documents/${selectedDocId}/versions`),
    enabled: Boolean(selectedDocId),
  });

  const currentVersionId = activeDoc?.current_version_id;

  const commentsQuery = useQuery({
    queryKey: ["document-comments", activeOrganizationId, selectedDocId, currentVersionId],
    queryFn: () =>
      apiRequest(`/documents/${selectedDocId}/versions/${currentVersionId}/comments`),
    enabled: Boolean(selectedDocId && currentVersionId),
  });

  async function handleSelectDoc(doc) {
    setSelectedDocId(doc.id);
    setDiffResult(null);
    setDownloadUrl(null);
    if (doc.current_version_id) {
      try {
        const res = await apiRequest(
          `/documents/${doc.id}/versions/${doc.current_version_id}/download-url`
        );
        setDownloadUrl(res.download_url);
      } catch {
        setDownloadUrl(null);
      }
    }
  }

  async function handleCompare() {
    if (!selectedDocId) return;
    try {
      const res = await apiRequest(
        `/documents/${selectedDocId}/compare?from_version=${compareFrom}&to_version=${compareTo}`
      );
      setDiffResult(res);
    } catch (err) {
      notify({ title: "Comparison failed", description: err.message, tone: "danger" });
    }
  }

  async function handleRestore(versionId) {
    try {
      await apiRequest(`/documents/${selectedDocId}/versions/${versionId}/restore`, {
        method: "POST",
      });
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      queryClient.invalidateQueries({
        queryKey: ["document-versions", activeOrganizationId, selectedDocId],
      });
      notify({ title: "Version restored as new head", tone: "success" });
    } catch (err) {
      notify({ title: "Restore failed", description: err.message, tone: "danger" });
    }
  }

  async function handleAddComment(e) {
    e.preventDefault();
    if (!selectedDocId || !currentVersionId || !commentBody.trim()) return;
    try {
      await apiRequest(
        `/documents/${selectedDocId}/versions/${currentVersionId}/comments`,
        {
          method: "POST",
          body: JSON.stringify({ body: commentBody }),
        }
      );
      setCommentBody("");
      queryClient.invalidateQueries({
        queryKey: ["document-comments", activeOrganizationId, selectedDocId, currentVersionId],
      });
    } catch (err) {
      notify({ title: "Comment failed", description: err.message, tone: "danger" });
    }
  }

  return (
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="Document Vault"
        title="Document Repository"
        description="Versioned document storage, integrity verification, text indexing, and redline comparisons."
      />

      <FileDropzone
        onUploaded={() => {
          queryClient.invalidateQueries({ queryKey: ["documents"] });
        }}
      />

      <div
        className={
          activeDoc ? "grid items-start gap-6 xl:grid-cols-[1fr_1.15fr]" : "w-full"
        }
      >
        <DataTable
          paginated
          pageSize={12}
          toolbarLeft={
            <div className="relative min-w-60 max-w-md flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search document titles and content..."
                className="h-8 pl-8 text-xs"
              />
            </div>
          }
          columns={[
            {
              key: "title",
              header: "Document",
              sortable: true,
              render: (row) => (
                <button
                  type="button"
                  onClick={() => handleSelectDoc(row)}
                  className="flex items-center gap-2 text-left font-medium text-foreground hover:underline"
                >
                  <FileText className="size-3.5 text-muted-foreground" />
                  <span>{row.title}</span>
                </button>
              ),
            },
            {
              key: "current_version_number",
              header: "Version",
              sortable: true,
              cellClassName: "font-mono-meta text-xs",
              render: (row) => (
                <StatusBadge tone="neutral">v{row.current_version_number}</StatusBadge>
              ),
            },
            {
              key: "processing",
              header: "Extraction",
              render: (row) => (
                <StatusPill
                  status={row.current_version?.processing_status || "pending"}
                  tone={
                    row.current_version?.processing_status === "completed"
                      ? "success"
                      : "neutral"
                  }
                />
              ),
            },
          ]}
          rows={docsQuery.data?.items || []}
          loading={docsQuery.isLoading}
          emptyTitle="No documents uploaded yet"
          emptyDescription="Drag and drop a contract document above to begin indexing and versioning."
        />

        {activeDoc ? (
          <Card className="gap-4 py-5 shadow-[var(--shadow-sm)]">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 px-5 pb-0">
              <div>
                <CardTitle className="text-base font-semibold text-foreground">
                  {activeDoc.title}
                </CardTitle>
                <div className="font-mono-meta text-[11px] text-muted-foreground">
                  v{activeDoc.current_version_number} ·{" "}
                  {activeDoc.current_version?.sha256_checksum?.slice(0, 16)}...
                </div>
              </div>
              {downloadUrl ? (
                <Button asChild variant="outline" size="sm">
                  <a href={downloadUrl} target="_blank" rel="noreferrer">
                    <Download className="size-3.5" />
                    Download
                  </a>
                </Button>
              ) : null}
            </CardHeader>

            <CardContent className="space-y-4 px-5">
              <FileDropzone
                existingDocumentId={activeDoc.id}
                onUploaded={() => {
                  queryClient.invalidateQueries({ queryKey: ["documents"] });
                  queryClient.invalidateQueries({
                    queryKey: ["document-versions", activeOrganizationId, activeDoc.id],
                  });
                }}
              />

              <Tabs defaultValue="preview">
                <div className="border-b border-border">
                  <TabsList variant="line" className="h-9">
                    <TabsTrigger value="preview">Preview</TabsTrigger>
                    <TabsTrigger value="versions">
                      <History className="size-3.5" />
                      Versions
                    </TabsTrigger>
                    <TabsTrigger value="compare">
                      <GitCompare className="size-3.5" />
                      Redline Diff
                    </TabsTrigger>
                    <TabsTrigger value="comments">
                      <MessageSquare className="size-3.5" />
                      Comments
                    </TabsTrigger>
                  </TabsList>
                </div>

                <TabsContent value="preview" className="mt-4">
                  <PdfViewer
                    url={
                      activeDoc.current_version?.mime_type === "application/pdf"
                        ? downloadUrl
                        : null
                    }
                    fallbackText={activeDoc.current_version?.extracted_text || ""}
                  />
                </TabsContent>

                <TabsContent value="versions" className="mt-4 space-y-2">
                  {(versionsQuery.data || []).map((v) => (
                    <div
                      key={v.id}
                      className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-mono-meta font-semibold">
                          v{v.version_number}
                        </span>{" "}
                        <span className="text-muted-foreground">
                          ({v.source_type}) — {v.original_filename}
                        </span>
                      </div>
                      {v.version_number !== activeDoc.current_version_number ? (
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => handleRestore(v.id)}
                        >
                          <RotateCcw className="size-3" />
                          Restore
                        </Button>
                      ) : (
                        <StatusBadge tone="success">Current</StatusBadge>
                      )}
                    </div>
                  ))}
                </TabsContent>

                <TabsContent value="compare" className="mt-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs">
                    <span>From v</span>
                    <Input
                      type="number"
                      min={1}
                      value={compareFrom}
                      onChange={(e) => setCompareFrom(Number(e.target.value))}
                      className="h-8 w-16 font-mono-meta"
                    />
                    <span>to v</span>
                    <Input
                      type="number"
                      min={1}
                      value={compareTo}
                      onChange={(e) => setCompareTo(Number(e.target.value))}
                      className="h-8 w-16 font-mono-meta"
                    />
                    <Button size="sm" variant="secondary" onClick={handleCompare}>
                      Compare
                    </Button>
                  </div>
                  {diffResult ? (
                    <div className="max-h-72 space-y-1 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono-meta text-xs">
                      <div className="mb-2 text-[11px] text-muted-foreground">
                        +{diffResult.additions} additions / -{diffResult.deletions} deletions
                      </div>
                      {diffResult.hunks.map((h, idx) =>
                        (h.op === "delete" ? h.from_lines : h.to_lines).map((line, lidx) => (
                          <div
                            key={`${idx}-${lidx}`}
                            className={
                              h.op === "insert"
                                ? "rounded-sm bg-success-subtle px-1.5 py-0.5 text-success"
                                : h.op === "delete"
                                  ? "rounded-sm bg-destructive/10 px-1.5 py-0.5 text-destructive line-through"
                                  : "px-1.5 py-0.5 text-muted-foreground"
                            }
                          >
                            {h.op === "insert" ? "+ " : h.op === "delete" ? "- " : "  "}
                            {line}
                          </div>
                        ))
                      )}
                    </div>
                  ) : null}
                </TabsContent>

                <TabsContent value="comments" className="mt-4 space-y-3">
                  <form onSubmit={handleAddComment} className="flex gap-2">
                    <Input
                      value={commentBody}
                      onChange={(e) => setCommentBody(e.target.value)}
                      placeholder="Add review note on current version..."
                    />
                    <Button type="submit" size="sm">
                      Post
                    </Button>
                  </form>
                  <div className="space-y-2">
                    {(commentsQuery.data || []).map((c) => (
                      <div
                        key={c.id}
                        className="rounded-md border border-border p-3 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <StatusPill
                            status={c.status}
                            tone={c.status === "resolved" ? "success" : "info"}
                          />
                          {c.status === "open" ? (
                            <button
                              type="button"
                              className="text-[11px] font-medium text-brand-accent hover:underline"
                              onClick={async () => {
                                await apiRequest(
                                  `/documents/${activeDoc.id}/versions/${currentVersionId}/comments/${c.id}/resolve`,
                                  { method: "PATCH" }
                                );
                                queryClient.invalidateQueries({
                                  queryKey: [
                                    "document-comments",
                                    activeOrganizationId,
                                    activeDoc.id,
                                    currentVersionId,
                                  ],
                                });
                              }}
                            >
                              Resolve
                            </button>
                          ) : null}
                        </div>
                        <p className="mt-1.5 text-foreground">{c.body}</p>
                      </div>
                    ))}
                  </div>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
