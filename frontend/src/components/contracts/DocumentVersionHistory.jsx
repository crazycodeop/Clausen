"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Copy,
  Download,
  ExternalLink,
  Eye,
  Lock,
  LockOpen,
  RotateCcw,
} from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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
  if (source === "upload") return "Upload";
  return source || "Unknown";
}

export function DocumentVersionHistory({
  documentId,
  documentTitle,
  currentVersionNumber,
  onPreviewVersion,
  onChanged,
}) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { activeOrganizationId } = useAuth();

  const [sessionDialog, setSessionDialog] = useState(null);
  const [openingDesktop, setOpeningDesktop] = useState(false);

  const versionsQuery = useQuery({
    queryKey: ["doc-versions", activeOrganizationId, documentId],
    queryFn: () => apiRequest(`/documents/${documentId}/versions`),
    enabled: Boolean(documentId),
  });

  const lockQuery = useQuery({
    queryKey: ["doc-lock", activeOrganizationId, documentId],
    queryFn: () => apiRequest(`/documents/${documentId}/lock`),
    enabled: Boolean(documentId),
  });

  const activeLock = lockQuery.data?.active_lock || null;

  async function handleOpenDesktop() {
    setOpeningDesktop(true);
    try {
      const session = await apiRequest(`/documents/${documentId}/webdav-session`, {
        method: "POST",
      });
      setSessionDialog(session);
      queryClient.invalidateQueries({ queryKey: ["doc-lock", activeOrganizationId, documentId] });
      if (!session.locked_by_other && session.office_uri?.startsWith("ms-")) {
        window.location.href = session.office_uri;
      }
    } catch (err) {
      notify({ title: "Could not open desktop session", description: err.message, tone: "danger" });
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
      const res = await apiRequest(
        `/documents/${documentId}/versions/${ver.id}/download-url`
      );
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
      notify({
        title: `Restored version ${ver.version_number} as a new version`,
        tone: "success",
      });
    } catch (err) {
      notify({ title: "Restore failed", description: err.message, tone: "danger" });
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-foreground">{documentTitle}</div>
          <div className="text-xs text-muted-foreground">
            Current version: v{currentVersionNumber}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" loading={openingDesktop} onClick={handleOpenDesktop}>
            <ExternalLink className="size-3.5" />
            Open in Desktop Application
          </Button>
        </div>
      </div>

      {activeLock ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning-border bg-warning-subtle px-3 py-2 text-xs text-warning">
          <div className="flex items-center gap-2">
            <Lock className="size-3.5 shrink-0" />
            <span>
              Currently locked by <span className="font-medium">{activeLock.owner_display_name}</span>{" "}
              until {new Date(activeLock.expires_at).toLocaleTimeString()}
            </span>
          </div>
          <Button size="xs" variant="outline" onClick={handleReleaseLock}>
            <LockOpen className="size-3" />
            Release Lock
          </Button>
        </div>
      ) : null}

      <div className="divide-y divide-border rounded-md border border-border">
        {(versionsQuery.data || []).length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-muted-foreground">
            No saved versions yet.
          </p>
        ) : (
          (versionsQuery.data || []).map((v) => {
            const isCurrent = v.version_number === currentVersionNumber;
            return (
              <div
                key={v.id}
                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-meta font-semibold text-foreground">
                      v{v.version_number}
                    </span>
                    <StatusBadge tone={isCurrent ? "success" : "neutral"}>
                      {isCurrent ? "Latest" : sourceLabel(v.source_type)}
                    </StatusBadge>
                    <span className="truncate text-muted-foreground">{v.original_filename}</span>
                    <span className="font-mono-meta text-[11px] text-muted-foreground">
                      {formatBytes(v.file_size_bytes)}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {v.version_description || sourceLabel(v.source_type)} ·{" "}
                    {new Date(v.created_at).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {onPreviewVersion ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => onPreviewVersion(v)}
                    >
                      <Eye className="size-3.5" />
                      Preview
                    </Button>
                  ) : null}
                  <Button size="xs" variant="ghost" onClick={() => handleDownload(v)}>
                    <Download className="size-3.5" />
                    Download
                  </Button>
                  {!isCurrent ? (
                    <Button size="xs" variant="outline" onClick={() => handleRestore(v)}>
                      <RotateCcw className="size-3" />
                      Restore
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </div>

      <Dialog open={Boolean(sessionDialog)} onOpenChange={(o) => !o && setSessionDialog(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Desktop editing link ready</DialogTitle>
            <DialogDescription>
              {sessionDialog?.locked_by_other
                ? `This document is currently locked by ${sessionDialog.active_lock?.owner_display_name}. Wait until they finish or release the lock before saving.`
                : "Changes saved in Microsoft Word or another WebDAV editor automatically create a new version in Clausen."}
            </DialogDescription>
          </DialogHeader>
          {sessionDialog ? (
            <div className="space-y-3">
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={sessionDialog.webdav_url}
                  className="font-mono-meta text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    await navigator.clipboard.writeText(sessionDialog.webdav_url);
                    notify({ title: "WebDAV link copied", tone: "success" });
                  }}
                >
                  <Copy className="size-3.5" />
                  Copy
                </Button>
              </div>
              <div className="rounded-md border border-border bg-surface-subtle p-3 text-xs leading-relaxed text-muted-foreground">
                <div>
                  <strong className="text-foreground">Windows:</strong> Word opens automatically
                  via the desktop handler, or paste the URL into File &rarr; Open.
                </div>
                <div className="mt-1">
                  <strong className="text-foreground">macOS:</strong> Use Word or Finder &rarr;
                  Connect to Server with the WebDAV URL.
                </div>
                <div className="mt-1">
                  Link expires {new Date(sessionDialog.expires_at).toLocaleString()}.
                </div>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            {sessionDialog?.office_uri?.startsWith("ms-") && !sessionDialog.locked_by_other ? (
              <Button asChild size="sm">
                <a href={sessionDialog.office_uri}>
                  <ExternalLink className="size-3.5" />
                  Launch Word
                </a>
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" onClick={() => setSessionDialog(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
