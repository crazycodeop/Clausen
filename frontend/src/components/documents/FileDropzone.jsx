"use client";

import { useRef, useState } from "react";
import { UploadCloud } from "lucide-react";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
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
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`Storage upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error("Network error uploading to storage."));
    xhr.send(file);
  });
}

export function FileDropzone({ contractId = null, existingDocumentId = null, onUploaded }) {
  const inputRef = useRef(null);
  const { notify } = useToast();
  const [dragging, setDragging] = useState(false);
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
      notify({ title: `Uploaded ${file.name} (v${version.version_number})`, tone: "success" });
      if (onUploaded) onUploaded(intent.document_id, version);
    } catch (err) {
      notify({ title: "Upload failed", description: err.message, tone: "danger" });
    } finally {
      setUploading(false);
      setTimeout(() => setProgress(0), 600);
    }
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        processFile(e.dataTransfer.files?.[0]);
      }}
      className={cn(
        "rounded-[8px] border border-dashed p-6 text-center transition-colors",
        dragging
          ? "border-primary bg-brand-accent-muted/60"
          : "border-input bg-card hover:border-primary/50 hover:bg-brand-accent-muted/20"
      )}
    >
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept=".pdf,.docx,.txt,.md,.csv,.png,.jpg,.jpeg"
        onChange={(e) => processFile(e.target.files?.[0])}
      />
      <div className="mx-auto flex size-11 items-center justify-center rounded-[8px] border border-border bg-secondary/80">
        <UploadCloud className="size-6 text-muted-foreground" strokeWidth={1.6} />
      </div>
      <p className="mt-3 text-xs font-medium text-foreground">
        {existingDocumentId ? "Upload a new version" : "Drop a PDF, DOCX, or TXT file here"}
      </p>
      <p className="mt-1 text-[11px] text-muted-foreground">
        Encrypted upload with integrity verification and automatic text indexing
      </p>
      {progress > 0 ? (
        <div className="mx-auto mt-3 w-52">
          <Progress value={progress} className="h-1.5" />
        </div>
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-3.5"
        loading={uploading}
        onClick={() => inputRef.current?.click()}
      >
        Choose File
      </Button>
    </div>
  );
}
