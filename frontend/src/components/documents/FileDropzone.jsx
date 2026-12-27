"use client";

import { useState } from "react";
import { Button, Progress, Upload } from "antd";
import { UploadCloud } from "lucide-react";
import { useToast } from "@/components/toast-provider";
import { apiRequest } from "@/services/apiClient";

async function sha256Hex(file) {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function uploadWithProgress(url, file, mimeType, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    xhr.setRequestHeader("Content-Type", mimeType);
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`Storage upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("Network error uploading to storage."));
    xhr.send(file);
  });
}

export function FileDropzone({
  contractId = null,
  existingDocumentId = null,
  documentType = "contract_draft",
  onUploaded,
  compact = false,
}) {
  const { notify } = useToast();
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);

  async function processFile(file) {
    if (!file) return;
    setUploading(true);
    setProgress(5);
    try {
      const mimeType = file.type || "application/octet-stream";
      const checksum = await sha256Hex(file);
      setProgress(15);

      const intent = existingDocumentId
        ? await apiRequest(`/documents/${existingDocumentId}/versions/upload-intent`, {
            method: "POST",
            body: JSON.stringify({
              filename: file.name,
              mime_type: mimeType,
              file_size_bytes: file.size,
              sha256_checksum: checksum,
            }),
          })
        : await apiRequest("/documents/upload-intent", {
            method: "POST",
            body: JSON.stringify({
              title: file.name.replace(/\.[^.]+$/, ""),
              contract_id: contractId,
              document_type: documentType,
              filename: file.name,
              mime_type: mimeType,
              file_size_bytes: file.size,
              sha256_checksum: checksum,
            }),
          });

      await uploadWithProgress(intent.upload_url, file, mimeType, (pct) =>
        setProgress(Math.max(20, Math.min(90, pct)))
      );
      setProgress(95);
      const version = await apiRequest(
        `/documents/${intent.document_id}/versions/${intent.version_id}/finalize`,
        { method: "POST" }
      );
      setProgress(100);
      notify({
        title: `Uploaded ${file.name} (v${version.version_number})`,
        tone: "success",
      });
      if (onUploaded) onUploaded(intent.document_id, version);
    } catch (err) {
      notify({ title: "Upload failed", description: err.message, tone: "danger" });
    } finally {
      setUploading(false);
      window.setTimeout(() => setProgress(0), 600);
    }
  }

  if (compact) {
    return (
      <Upload
        showUploadList={false}
        accept=".pdf,.docx,.txt,.md,.csv,.png,.jpg,.jpeg"
        beforeUpload={(file) => {
          processFile(file);
          return false;
        }}
      >
        <Button loading={uploading} size="small">
          Upload File
        </Button>
      </Upload>
    );
  }

  return (
    <Upload.Dragger
      showUploadList={false}
      accept=".pdf,.docx,.txt,.md,.csv,.png,.jpg,.jpeg"
      disabled={uploading}
      beforeUpload={(file) => {
        processFile(file);
        return false;
      }}
      style={{ padding: "12px 16px" }}
    >
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
        <UploadCloud size={22} style={{ color: "var(--cl-text-muted)" }} />
        <div style={{ fontSize: 13, color: "var(--cl-text-muted)" }}>
          Drag and drop a file here, or click to choose from your device
        </div>
        <Button size="small" loading={uploading}>
          {uploading ? "Uploading..." : "Choose File"}
        </Button>
        {progress > 0 ? (
          <Progress
            percent={progress}
            size="small"
            showInfo={false}
            style={{ maxWidth: 260, width: "100%", marginTop: 4 }}
          />
        ) : null}
      </div>
    </Upload.Dragger>
  );
}
