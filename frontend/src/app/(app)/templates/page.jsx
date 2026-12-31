"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Input, Modal, Space, Tooltip } from "antd";
import { Archive, Copy, Download, ExternalLink, Eye, Plus, Search, Upload, X } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { DocumentFileViewer } from "@/components/documents/DocumentFileViewer";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { RichTextEditor } from "@/components/templates/RichTextEditor";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest, getAccessToken } from "@/services/apiClient";

export default function TemplatesPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [tab, setTab] = useState("list"); // "list" | "editor"
  const [search, setSearch] = useState("");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadName, setUploadName] = useState("");
  const [uploadDesc, setUploadDesc] = useState("");
  const [uploadFile, setUploadFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [editorName, setEditorName] = useState("");
  const [editorDesc, setEditorDesc] = useState("");
  const [editorHtml, setEditorHtml] = useState(
    "<p>This Agreement is made between {{party_name}} and {{counterparty_name}}.</p>"
  );
  const [savingEditor, setSavingEditor] = useState(false);

  const [previewTarget, setPreviewTarget] = useState(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState(null);
  const [sessionDialog, setSessionDialog] = useState(null);
  const [openingDesktopId, setOpeningDesktopId] = useState(null);

  const [newVerTarget, setNewVerTarget] = useState(null);
  const [newVerFile, setNewVerFile] = useState(null);
  const [newVerNote, setNewVerNote] = useState("");
  const [uploadingVer, setUploadingVer] = useState(false);

  const templatesQuery = useQuery({
    queryKey: ["templates", activeOrganizationId, search],
    queryFn: () => {
      const p = new URLSearchParams();
      if (search.trim()) p.set("q", search.trim());
      return apiRequest(`/templates?${p.toString()}`);
    },
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const rows = templatesQuery.data || [];

  async function handleUpload(e) {
    e.preventDefault();
    if (!uploadFile || !uploadName.trim()) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("name", uploadName.trim());
      if (uploadDesc.trim()) fd.append("description", uploadDesc.trim());
      fd.append("file", uploadFile);
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";
      const tok = getAccessToken();
      const res = await fetch(`${apiBase}/templates/upload`, {
        method: "POST",
        headers: {
          ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
          ...(activeOrganizationId ? { "X-Organization-Id": activeOrganizationId } : {}),
        },
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Upload failed.");
      setUploadOpen(false);
      setUploadName("");
      setUploadDesc("");
      setUploadFile(null);
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      notify({ title: "Template uploaded", tone: "success" });
    } catch (err) {
      notify({ title: "Upload failed", description: err.message, tone: "danger" });
    } finally {
      setUploading(false);
    }
  }

  async function handleSaveEditor() {
    if (!editorName.trim()) {
      notify({ title: "Enter a template name", tone: "danger" });
      return;
    }
    setSavingEditor(true);
    try {
      await apiRequest("/templates", {
        method: "POST",
        body: JSON.stringify({
          name: editorName.trim(),
          description: editorDesc.trim() || null,
          template_format: "tiptap",
          content_html: editorHtml,
          content_json: {},
        }),
      });
      setEditorName("");
      setEditorDesc("");
      setTab("list");
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      notify({ title: "Template saved", tone: "success" });
    } catch (err) {
      notify({ title: "Could not save template", description: err.message, tone: "danger" });
    } finally {
      setSavingEditor(false);
    }
  }

  async function handleDownload(t) {
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";
      const tok = getAccessToken();
      const res = await fetch(`${apiBase}/templates/${t.id}/download`, {
        headers: {
          ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
          ...(activeOrganizationId ? { "X-Organization-Id": activeOrganizationId } : {}),
        },
      });
      if (!res.ok) throw new Error("Download failed.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = t.current_version?.original_filename || `${t.name}.docx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify({ title: "Download failed", description: err.message, tone: "danger" });
    }
  }

  async function handlePreview(t) {
    setPreviewTarget(t);
    setPreviewBlobUrl(null);
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";
      const tok = getAccessToken();
      const res = await fetch(`${apiBase}/templates/${t.id}/download`, {
        headers: {
          ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
          ...(activeOrganizationId ? { "X-Organization-Id": activeOrganizationId } : {}),
        },
      });
      if (res.ok) {
        const blob = await res.blob();
        setPreviewBlobUrl(URL.createObjectURL(blob));
      }
    } catch {}
  }

  async function handleWebDav(t) {
    setOpeningDesktopId(t.id);
    try {
      const session = await apiRequest(`/templates/${t.id}/webdav-session`, {
        method: "POST",
      });
      setSessionDialog({ ...session, templateName: t.name });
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
      setOpeningDesktopId(null);
    }
  }

  async function handleUploadNewVersion(e) {
    if (e?.preventDefault) e.preventDefault();
    if (!newVerTarget || !newVerFile) return;
    setUploadingVer(true);
    try {
      const fd = new FormData();
      if (newVerNote.trim()) fd.append("change_note", newVerNote.trim());
      fd.append("file", newVerFile);
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";
      const tok = getAccessToken();
      const res = await fetch(`${apiBase}/templates/${newVerTarget.id}/versions/upload`, {
        method: "POST",
        headers: {
          ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
          ...(activeOrganizationId ? { "X-Organization-Id": activeOrganizationId } : {}),
        },
        body: fd,
      });
      if (!res.ok) {
        let msg = "Failed to upload new template version.";
        try {
          const j = await res.json();
          msg = j?.error?.message || j?.detail || msg;
        } catch {}
        throw new Error(msg);
      }
      const created = await res.json();
      setNewVerTarget(null);
      setNewVerFile(null);
      setNewVerNote("");
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      notify({
        title: `Uploaded v${created.version_number} for ${newVerTarget.name}`,
        tone: "success",
      });
    } catch (err) {
      notify({
        title: "Version upload failed",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setUploadingVer(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Contract Templates"
        count={tab === "list" ? rows.length : null}
        subtitle="Reusable DOCX and rich-text agreements with dynamic placeholders."
        actions={
          <Space wrap size={8}>
            <Button
              onClick={async () => {
                try {
                  await apiRequest("/templates/seed-samples", { method: "POST" });
                  queryClient.invalidateQueries({ queryKey: ["templates"] });
                  notify({ title: "Sample templates loaded", tone: "success" });
                } catch (err) {
                  notify({ title: "Failed", description: err.message, tone: "danger" });
                }
              }}
            >
              Load Samples
            </Button>
            <Button icon={<Upload size={14} />} onClick={() => setUploadOpen(true)}>
              Upload DOCX
            </Button>
            <Button
              type="primary"
              icon={<Plus size={14} />}
              onClick={() => setTab(tab === "editor" ? "list" : "editor")}
            >
              {tab === "editor" ? "Back to List" : "Create in Editor"}
            </Button>
          </Space>
        }
      />

      {tab === "editor" ? (
        <div className="cl-panel">
          <div
            className="cl-panel-header"
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: 10,
            }}
          >
            <Input
              placeholder="Template name (e.g. Mutual NDA)"
              value={editorName}
              onChange={(e) => setEditorName(e.target.value)}
            />
            <Input
              placeholder="Short description (optional)"
              value={editorDesc}
              onChange={(e) => setEditorDesc(e.target.value)}
            />
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <Button type="primary" loading={savingEditor} onClick={handleSaveEditor}>
                Save Template
              </Button>
            </div>
          </div>
          <div style={{ padding: 18 }}>
            <RichTextEditor value={editorHtml} onChange={setEditorHtml} />
          </div>
        </div>
      ) : (
        <DataTable
          showFooterSummary
          toolbarRight={
            <Input
              allowClear
              placeholder="Search templates..."
              prefix={<Search size={14} style={{ color: "var(--cl-text-muted)" }} />}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="cl-dt-search"
              style={{ width: "100%", maxWidth: 260, minWidth: 160 }}
            />
          }
          columns={[
            {
              key: "name",
              header: "Template",
              sortable: true,
              render: (t) => (
                <div style={{ maxWidth: 620 }}>
                  <div style={{ fontWeight: 500, color: "var(--cl-text)" }}>{t.name}</div>
                  {t.description ? (
                    <div
                      style={{
                        fontSize: 12,
                        color: "var(--cl-text-muted)",
                        marginTop: 2,
                        lineHeight: "17px",
                      }}
                    >
                      {t.description}
                    </div>
                  ) : null}
                </div>
              ),
            },
            {
              key: "template_format",
              header: "Format",
              width: 90,
              render: (t) => (
                <StatusBadge tone="neutral">
                  {String(t.template_format || "docx").toUpperCase()}
                </StatusBadge>
              ),
            },
            {
              key: "version",
              header: "Version",
              width: 80,
              render: (t) => (
                <span className="font-mono-meta" style={{ color: "var(--cl-text-muted)" }}>
                  v{t.current_version?.version_number || 1}
                </span>
              ),
            },
            {
              key: "is_active",
              header: "Status",
              width: 92,
              render: (t) => (
                <StatusPill
                  status={t.is_active ? "Active" : "Archived"}
                  tone={t.is_active ? "success" : "neutral"}
                />
              ),
            },
            {
              key: "actions",
              header: "",
              align: "right",
              width: 148,
              render: (t) => (
                <Space size={2}>
                  <Tooltip title="Preview">
                    <Button
                      type="text"
                      size="small"
                      aria-label="Preview template"
                      icon={<Eye size={14} style={{ color: "var(--cl-text-muted)" }} />}
                      onClick={() => handlePreview(t)}
                    />
                  </Tooltip>
                  <Tooltip title="Download">
                    <Button
                      type="text"
                      size="small"
                      aria-label="Download template"
                      icon={<Download size={14} style={{ color: "var(--cl-text-muted)" }} />}
                      onClick={() => handleDownload(t)}
                    />
                  </Tooltip>
                  <Tooltip title="Upload new version">
                    <Button
                      type="text"
                      size="small"
                      aria-label="Upload new version"
                      icon={<Upload size={14} style={{ color: "var(--cl-text-muted)" }} />}
                      onClick={() => {
                        setNewVerTarget(t);
                        setNewVerFile(null);
                        setNewVerNote("");
                      }}
                    />
                  </Tooltip>
                  <Tooltip title="Edit in Desktop">
                    <Button
                      type="text"
                      size="small"
                      aria-label="Edit in Desktop"
                      loading={openingDesktopId === t.id}
                      icon={<ExternalLink size={14} style={{ color: "var(--cl-text-muted)" }} />}
                      onClick={() => handleWebDav(t)}
                    />
                  </Tooltip>
                  <Tooltip title="Archive">
                    <Button
                      type="text"
                      size="small"
                      aria-label="Archive template"
                      icon={<Archive size={14} style={{ color: "var(--cl-danger-text)" }} />}
                      onClick={async () => {
                        await apiRequest(`/templates/${t.id}/archive`, { method: "POST" });
                        queryClient.invalidateQueries({ queryKey: ["templates"] });
                        notify({ title: "Template archived", tone: "info" });
                      }}
                    />
                  </Tooltip>
                </Space>
              ),
            },
          ]}
          rows={rows}
          loading={templatesQuery.isLoading}
          emptyTitle="No templates yet"
          emptyDescription="Upload a DOCX template or create one in the editor."
        />
      )}

      <Modal
        open={uploadOpen}
        onCancel={() => setUploadOpen(false)}
        title="Upload DOCX Template"
        closeIcon={<X size={16} />}
        footer={[
          <Button key="cancel" onClick={() => setUploadOpen(false)}>
            Cancel
          </Button>,
          <Button key="upload" type="primary" loading={uploading} onClick={handleUpload}>
            Upload
          </Button>,
        ]}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14, paddingTop: 4 }}>
          <FormField label="Template Name" htmlFor="tpl-name" required>
            <Input
              id="tpl-name"
              placeholder="e.g. Mutual Non-Disclosure Agreement"
              value={uploadName}
              onChange={(e) => setUploadName(e.target.value)}
            />
          </FormField>
          <FormField label="Description" htmlFor="tpl-desc">
            <Input.TextArea
              id="tpl-desc"
              rows={2}
              placeholder="Brief summary of when to use this template"
              value={uploadDesc}
              onChange={(e) => setUploadDesc(e.target.value)}
            />
          </FormField>
          <FormField label="DOCX File" htmlFor="tpl-file" required>
            <input
              id="tpl-file"
              type="file"
              accept=".docx"
              style={{ fontSize: 12.5, color: "var(--cl-text-secondary)" }}
              onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
            />
          </FormField>
        </div>
      </Modal>

      <Modal
        open={Boolean(previewTarget)}
        onCancel={() => setPreviewTarget(null)}
        title={previewTarget?.name}
        width={1040}
        footer={null}
        closeIcon={<X size={16} />}
      >
        {previewTarget ? (
          <DocumentFileViewer
            url={previewBlobUrl}
            mimeType={
              previewTarget.current_version?.mime_type ||
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            }
            filename={
              previewTarget.current_version?.original_filename || `${previewTarget.name}.docx`
            }
            fallbackText={previewTarget.current_version?.content_html || ""}
          />
        ) : null}
      </Modal>

      <Modal
        open={Boolean(newVerTarget)}
        onCancel={() => setNewVerTarget(null)}
        title={`Upload new version — ${newVerTarget?.name || ""}`}
        closeIcon={<X size={16} />}
        footer={[
          <Button key="cancel" onClick={() => setNewVerTarget(null)}>
            Cancel
          </Button>,
          <Button
            key="upload"
            type="primary"
            disabled={!newVerFile}
            loading={uploadingVer}
            onClick={handleUploadNewVersion}
          >
            Upload Version
          </Button>,
        ]}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14, paddingTop: 4 }}>
          <div style={{ fontSize: 12.5, color: "var(--cl-text-muted)" }}>
            Current version: v{newVerTarget?.current_version?.version_number || 1}. Uploading a
            DOCX creates a new immutable version and preserves all previous versions.
          </div>
          <FormField label="Change Note" htmlFor="tpl-ver-note">
            <Input.TextArea
              id="tpl-ver-note"
              rows={2}
              placeholder="Optional summary of what changed in this version"
              value={newVerNote}
              onChange={(e) => setNewVerNote(e.target.value)}
            />
          </FormField>
          <FormField label="New DOCX File" htmlFor="tpl-ver-file" required>
            <input
              id="tpl-ver-file"
              type="file"
              accept=".docx"
              style={{ fontSize: 12.5, color: "var(--cl-text-secondary)" }}
              onChange={(e) => setNewVerFile(e.target.files?.[0] || null)}
            />
          </FormField>
        </div>
      </Modal>

      <Modal
        open={Boolean(sessionDialog)}
        onCancel={() => {
          setSessionDialog(null);
          queryClient.invalidateQueries({ queryKey: ["templates"] });
        }}
        title="Desktop editing link ready"
        closeIcon={<X size={16} />}
        footer={[
          sessionDialog?.office_uri?.startsWith("ms-") && !sessionDialog.locked_by_other ? (
            <Button key="word" type="primary" href={sessionDialog.office_uri}>
              Launch Word
            </Button>
          ) : null,
          <Button
            key="close"
            onClick={() => {
              setSessionDialog(null);
              queryClient.invalidateQueries({ queryKey: ["templates"] });
            }}
          >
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
    </div>
  );
}
