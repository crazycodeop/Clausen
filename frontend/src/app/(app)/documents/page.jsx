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
import { FileDropzone } from "@/components/documents/FileDropzone";
import { PdfViewer } from "@/components/documents/PdfViewer";
import { Badge, StatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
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

  const activeDoc = (docsQuery.data?.items || []).find((d) => d.id === selectedDocId) || null;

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
      queryClient.invalidateQueries({ queryKey: ["document-versions", activeOrganizationId, selectedDocId] });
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
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Document Repository
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Immutable object-storage versioning, SHA-256 verification, text/OCR indexing, and redline diffs.
          </p>
        </div>
      </div>

      <FileDropzone
        onUploaded={() => {
          queryClient.invalidateQueries({ queryKey: ["documents"] });
        }}
      />

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Full-text search across document titles and content..."
          className="pl-9"
        />
      </div>

      <div className={activeDoc ? "grid gap-5 lg:grid-cols-[1.1fr_1fr]" : ""}>
        <DataTable
          columns={[
            {
              key: "title",
              header: "Document",
              render: (row) => (
                <button
                  type="button"
                  onClick={() => handleSelectDoc(row)}
                  className="flex items-center gap-2 text-left font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <span>{row.title}</span>
                </button>
              ),
            },
            {
              key: "current_version_number",
              header: "Version",
              cellClassName: "font-mono-meta text-xs",
              render: (row) => <Badge tone="neutral">v{row.current_version_number}</Badge>,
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
        />

        {activeDoc ? (
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold">{activeDoc.title}</h2>
                <div className="font-mono-meta text-[11px] text-[var(--text-muted)]">
                  v{activeDoc.current_version_number} •{" "}
                  {activeDoc.current_version?.sha256_checksum?.slice(0, 16)}...
                </div>
              </div>
              {downloadUrl ? (
                <a
                  href={downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-strong)] px-3 text-xs font-medium hover:bg-[var(--bg-surface-hover)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </a>
              ) : null}
            </div>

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
              <TabsList>
                <TabsTrigger value="preview">Preview</TabsTrigger>
                <TabsTrigger value="versions">
                  <History className="mr-1 h-3.5 w-3.5" />
                  Versions
                </TabsTrigger>
                <TabsTrigger value="compare">
                  <GitCompare className="mr-1 h-3.5 w-3.5" />
                  Redline Diff
                </TabsTrigger>
                <TabsTrigger value="comments">
                  <MessageSquare className="mr-1 h-3.5 w-3.5" />
                  Comments
                </TabsTrigger>
              </TabsList>

              <TabsContent value="preview" className="mt-3">
                <PdfViewer
                  url={
                    activeDoc.current_version?.mime_type === "application/pdf"
                      ? downloadUrl
                      : null
                  }
                  fallbackText={activeDoc.current_version?.extracted_text || ""}
                />
              </TabsContent>

              <TabsContent value="versions" className="mt-3 space-y-2">
                {(versionsQuery.data || []).map((v) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between rounded border border-[var(--border-subtle)] px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono-meta font-semibold">v{v.version_number}</span>{" "}
                      <span className="text-[var(--text-secondary)]">
                        ({v.source_type}) — {v.original_filename}
                      </span>
                    </div>
                    {v.version_number !== activeDoc.current_version_number ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleRestore(v.id)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Restore
                      </Button>
                    ) : (
                      <Badge tone="success">Current</Badge>
                    )}
                  </div>
                ))}
              </TabsContent>

              <TabsContent value="compare" className="mt-3 space-y-3">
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
                  <div className="max-h-72 overflow-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 font-mono-meta text-xs space-y-1">
                    <div className="text-[11px] text-[var(--text-muted)] mb-2">
                      +{diffResult.additions} additions / -{diffResult.deletions} deletions
                    </div>
                    {diffResult.hunks.map((h, idx) =>
                      (h.op === "delete" ? h.from_lines : h.to_lines).map((line, lidx) => (
                        <div
                          key={`${idx}-${lidx}`}
                          className={
                            h.op === "insert"
                              ? "bg-[var(--status-success-bg)] text-[var(--status-success)] px-1"
                              : h.op === "delete"
                                ? "bg-[var(--status-danger-bg)] text-[var(--status-danger)] line-through px-1"
                                : "text-[var(--text-secondary)] px-1"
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

              <TabsContent value="comments" className="mt-3 space-y-3">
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
                      className="rounded border border-[var(--border-subtle)] p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <StatusPill
                          status={c.status}
                          tone={c.status === "resolved" ? "success" : "info"}
                        />
                        {c.status === "open" ? (
                          <button
                            type="button"
                            className="text-[11px] text-[var(--accent-primary)] hover:underline cursor-pointer"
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
                      <p className="mt-1.5 text-[var(--text-primary)]">{c.body}</p>
                    </div>
                  ))}
                </div>
              </TabsContent>
            </Tabs>
          </div>
        ) : null}
      </div>
    </div>
  );
}
