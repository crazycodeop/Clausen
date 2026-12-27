"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Modal, Space } from "antd";
import { Download, Eye, X } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { DocumentFileViewer } from "@/components/documents/DocumentFileViewer";
import { FileDropzone } from "@/components/documents/FileDropzone";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function DocumentsPage() {
  const queryClient = useQueryClient();
  const { isAuthenticated, activeOrganizationId } = useAuth();
  const [previewDoc, setPreviewDoc] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);

  const docsQuery = useQuery({
    queryKey: ["documents-all", activeOrganizationId],
    queryFn: () => apiRequest("/documents?page_size=100"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  async function openPreview(doc) {
    setPreviewDoc(doc);
    setPreviewUrl(null);
    if (doc.current_version_id) {
      const res = await apiRequest(
        `/documents/${doc.id}/versions/${doc.current_version_id}/download-url`
      );
      setPreviewUrl(res.download_url);
    }
  }

  return (
    <div>
      <PageHeader
        title="Documents"
        count={(docsQuery.data?.items || []).length}
        subtitle="Uploaded agreements, stamp papers, and supporting files."
      />
      <div style={{ marginBottom: 16 }}>
        <FileDropzone
          onUploaded={() => queryClient.invalidateQueries({ queryKey: ["documents-all"] })}
        />
      </div>
      <DataTable
        searchable
        paginated
        columns={[
          { key: "title", header: "Title", sortable: true },
          {
            key: "document_type",
            header: "Type",
            render: (d) => <StatusBadge tone="neutral">{d.document_type}</StatusBadge>,
          },
          {
            key: "current_version_number",
            header: "Version",
            render: (d) => (
              <span className="font-mono-meta">v{d.current_version_number}</span>
            ),
          },
          {
            key: "actions",
            header: "Actions",
            align: "right",
            render: (d) => (
              <Space size={2}>
                <Button
                  type="text"
                  size="small"
                  aria-label="Preview document"
                  icon={<Eye size={14} style={{ color: "var(--cl-text-muted)" }} />}
                  onClick={() => openPreview(d)}
                />
                <Button
                  type="text"
                  size="small"
                  aria-label="Download document"
                  icon={<Download size={14} style={{ color: "var(--cl-text-muted)" }} />}
                  onClick={async () => {
                    if (!d.current_version_id) return;
                    const res = await apiRequest(
                      `/documents/${d.id}/versions/${d.current_version_id}/download-url`
                    );
                    window.open(res.download_url, "_blank", "noopener,noreferrer");
                  }}
                />
              </Space>
            ),
          },
        ]}
        rows={docsQuery.data?.items || []}
        loading={docsQuery.isLoading}
        emptyTitle="No documents uploaded"
      />

      <Modal
        open={Boolean(previewDoc)}
        onCancel={() => setPreviewDoc(null)}
        title={previewDoc?.title}
        width={1040}
        footer={null}
        closeIcon={<X size={16} />}
      >
        {previewDoc ? (
          <DocumentFileViewer
            url={previewUrl}
            mimeType={previewDoc.current_version?.mime_type || ""}
            filename={previewDoc.current_version?.original_filename || previewDoc.title}
            fallbackText={previewDoc.current_version?.extracted_text || ""}
          />
        ) : null}
      </Modal>
    </div>
  );
}
